import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Workspace from "../models/Workspace.js";
import Channel from "../models/Channel.js";
import User from "../models/User.js";

export const attachSocketServer = (httpServer, allowedOrigins = ["http://localhost:5173"]) => {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error("Origin not allowed by Socket.IO CORS"));
      },
      methods: ["GET", "POST"],
    },
  });

  // Authenticate every socket connection with the same JWT used by REST APIs.
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Authentication required"));

      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (!mongoose.isValidObjectId(payload.userId)) {
        return next(new Error("Invalid authentication token"));
      }

      socket.userId = payload.userId;
      User.findById(payload.userId)
        .select("username")
        .lean()
        .then((user) => {
          socket.data.username = user?.username || "Someone";
          socket.data.voiceState = {};
          next();
        })
        .catch(() => next(new Error("Could not load user profile")));
    } catch {
      next(new Error("Invalid or expired authentication token"));
    }
  });

  // Track active sockets and custom status per user across multiple browser tabs.
  const activeSocketsByUser = new Map();
  const userStatusByUser = new Map();
  const VALID_STATUSES = new Set(["online", "idle", "dnd", "offline"]);

  const checkChannelAccess = async (channelId, userId) => {
    if (!mongoose.isValidObjectId(channelId)) return null;
    const channel = await Channel.findById(channelId).select("workspace type recipients").lean();
    if (!channel) return null;
    if (channel.type === "dm") {
      const ok = channel.recipients?.some((id) => String(id) === String(userId));
      return ok ? channel : null;
    }
    const ok = await Workspace.exists({ _id: channel.workspace, members: userId });
    return ok ? channel : null;
  };

  const getVoiceRoomParticipants = async (channelId) => {
    const room = `voice:${channelId}`;
    const socketsInRoom = await io.in(room).fetchSockets();
    return socketsInRoom.map((s) => ({
      peerId: s.id,
      userId: String(s.userId),
      username: s.data.username || "Someone",
      isMuted: Boolean(s.data.voiceState?.[channelId]?.isMuted),
      hasVideo: Boolean(s.data.voiceState?.[channelId]?.hasVideo),
      isScreen: Boolean(s.data.voiceState?.[channelId]?.isScreen),
    }));
  };

  const broadcastVoiceOccupancy = async (channelId, channelDoc = null) => {
    try {
      const ch =
        channelDoc ||
        (mongoose.isValidObjectId(channelId)
          ? await Channel.findById(channelId).select("workspace type").lean()
          : null);
      if (!ch) return;
      const participants = await getVoiceRoomParticipants(channelId);
      if (ch.workspace) {
        io.to(`workspace:${ch.workspace}`).emit("voice:occupancy", {
          workspaceId: String(ch.workspace),
          channelId: String(channelId),
          participants,
        });
      } else {
        io.to(`channel:${channelId}`).emit("voice:occupancy", {
          workspaceId: null,
          channelId: String(channelId),
          participants,
        });
      }
    } catch {
      // Best-effort live voice occupancy update
    }
  };

  io.on("connection", (socket) => {
    const userId = String(socket.userId);
    const userSockets = activeSocketsByUser.get(userId) || new Set();
    const wasOffline = userSockets.size === 0;
    userSockets.add(socket.id);
    activeSocketsByUser.set(userId, userSockets);

    const requestedStatus = socket.handshake.auth?.status;
    if (wasOffline) {
      const initialStatus = VALID_STATUSES.has(requestedStatus) ? requestedStatus : "online";
      userStatusByUser.set(userId, initialStatus);
      if (initialStatus !== "offline") {
        socket.broadcast.emit("presence:changed", { userId, status: initialStatus });
      }
    }

    // Send initial online presence snapshot
    const onlineSnapshot = [];
    for (const [uid, sockets] of activeSocketsByUser.entries()) {
      if (sockets.size > 0) {
        const st = userStatusByUser.get(uid) || "online";
        if (st !== "offline") {
          onlineSnapshot.push({ userId: uid, status: st });
        }
      }
    }
    socket.emit("presence:sync", { users: onlineSnapshot });

    socket.on("presence:update", (status) => {
      if (!VALID_STATUSES.has(status)) return;
      userStatusByUser.set(userId, status);
      io.emit("presence:changed", { userId, status });
    });

    // Subscribe to workspace-level live events (such as live voice channel occupancy)
    socket.on("workspace:watch", async (workspaceId, callback) => {
      try {
        if (!mongoose.isValidObjectId(workspaceId)) {
          return callback?.({ ok: false });
        }
        const isMember = await Workspace.exists({ _id: workspaceId, members: socket.userId });
        if (!isMember) return callback?.({ ok: false });

        for (const room of socket.rooms) {
          if (room.startsWith("workspace:")) socket.leave(room);
        }
        socket.join(`workspace:${workspaceId}`);

        const channels = await Channel.find({ workspace: workspaceId }).select("_id").lean();
        const occupancy = {};
        for (const ch of channels) {
          const cid = String(ch._id);
          const participants = await getVoiceRoomParticipants(cid);
          if (participants.length > 0) {
            occupancy[cid] = participants;
          }
        }
        callback?.({ ok: true, occupancy });
      } catch {
        callback?.({ ok: false });
      }
    });

    socket.on("typing:start", async (channelId) => {
      try {
        const channel = await checkChannelAccess(channelId, socket.userId);
        if (!channel || !socket.rooms.has(`channel:${channelId}`)) return;
        socket.to(`channel:${channelId}`).emit("typing:changed", {
          userId,
          username: socket.data.username || "Someone",
          isTyping: true,
        });
      } catch {
        // Typing indicators are best-effort
      }
    });

    // WebRTC signaling: join the voice room for an authorized channel.
    socket.on("voice:join", async (channelId, callback) => {
      try {
        const channel = await checkChannelAccess(channelId, socket.userId);
        if (!channel) {
          return callback?.({
            ok: false,
            message: "You do not have access to this voice channel",
          });
        }

        const room = `voice:${channelId}`;
        if (socket.rooms.has(room)) {
          return callback?.({ ok: true, peers: [] });
        }

        const existingSockets = await io.in(room).fetchSockets();

        socket.data.voiceState = socket.data.voiceState || {};
        socket.data.voiceState[channelId] = { isMuted: false, hasVideo: false, isScreen: false };
        socket.join(room);

        socket.to(room).emit("voice:peer-joined", {
          peerId: socket.id,
          userId,
          username: socket.data.username || "Someone",
        });

        callback?.({
          ok: true,
          peers: existingSockets.map((peer) => ({
            peerId: peer.id,
            userId: String(peer.userId),
            username: peer.data.username || "Someone",
            isMuted: Boolean(peer.data.voiceState?.[channelId]?.isMuted),
            hasVideo: Boolean(peer.data.voiceState?.[channelId]?.hasVideo),
            isScreen: Boolean(peer.data.voiceState?.[channelId]?.isScreen),
          })),
        });

        void broadcastVoiceOccupancy(channelId, channel);
      } catch {
        callback?.({
          ok: false,
          message: "Could not join the voice channel",
        });
      }
    });

    const relayVoiceSignal = (eventName, payload) => {
      try {
        const { to, channelId, description, candidate } = payload || {};
        if (typeof to !== "string" || !mongoose.isValidObjectId(channelId)) {
          return;
        }

        const room = `voice:${channelId}`;
        const targetSocket = io.sockets.sockets.get(to);

        if (!socket.rooms.has(room) || !targetSocket || !targetSocket.rooms.has(room)) {
          return;
        }

        socket.to(to).emit(eventName, {
          from: socket.id,
          username: socket.data.username || "Someone",
          channelId,
          ...(description ? { description } : {}),
          ...(candidate ? { candidate } : {}),
        });
      } catch {
        // Signaling errors should not interrupt other real-time features.
      }
    };

    socket.on("voice:offer", (payload) => {
      relayVoiceSignal("voice:offer", payload);
    });

    socket.on("voice:answer", (payload) => {
      relayVoiceSignal("voice:answer", payload);
    });

    socket.on("voice:ice-candidate", (payload) => {
      relayVoiceSignal("voice:ice-candidate", payload);
    });

    socket.on("voice:video-toggle", (payload) => {
      try {
        const { channelId, hasVideo, isScreen } = payload || {};
        if (!mongoose.isValidObjectId(channelId)) return;
        const room = `voice:${channelId}`;
        if (!socket.rooms.has(room)) return;

        socket.data.voiceState = socket.data.voiceState || {};
        socket.data.voiceState[channelId] = {
          ...(socket.data.voiceState[channelId] || {}),
          hasVideo: Boolean(hasVideo),
          isScreen: Boolean(isScreen),
        };

        socket.to(room).emit("voice:video-toggle", {
          peerId: socket.id,
          hasVideo: Boolean(hasVideo),
          isScreen: Boolean(isScreen),
        });
        void broadcastVoiceOccupancy(channelId);
      } catch {
        // Best effort
      }
    });

    socket.on("voice:mute-toggle", (payload) => {
      try {
        const { channelId, isMuted } = payload || {};
        if (!mongoose.isValidObjectId(channelId)) return;
        const room = `voice:${channelId}`;
        if (!socket.rooms.has(room)) return;

        socket.data.voiceState = socket.data.voiceState || {};
        socket.data.voiceState[channelId] = {
          ...(socket.data.voiceState[channelId] || {}),
          isMuted: Boolean(isMuted),
        };

        socket.to(room).emit("voice:mute-toggle", {
          peerId: socket.id,
          isMuted: Boolean(isMuted),
        });
        void broadcastVoiceOccupancy(channelId);
      } catch {
        // Best effort
      }
    });

    socket.on("voice:leave", (channelId) => {
      if (!mongoose.isValidObjectId(channelId)) return;

      const room = `voice:${channelId}`;
      if (!socket.rooms.has(room)) return;

      if (socket.data.voiceState) delete socket.data.voiceState[channelId];
      socket.to(room).emit("voice:peer-left", {
        peerId: socket.id,
      });

      socket.leave(room);
      void broadcastVoiceOccupancy(channelId);
    });

    socket.on("disconnecting", () => {
      for (const room of socket.rooms) {
        if (room.startsWith("voice:")) {
          const cid = room.slice("voice:".length);
          socket.to(room).emit("voice:peer-left", {
            peerId: socket.id,
          });
          // Broadcast updated occupancy right after disconnect completes
          setTimeout(() => void broadcastVoiceOccupancy(cid), 30);
        }
      }
    });

    socket.on("typing:stop", (channelId) => {
      if (typeof channelId === "string" && socket.rooms.has(`channel:${channelId}`)) {
        socket.to(`channel:${channelId}`).emit("typing:changed", {
          userId,
          isTyping: false,
        });
      }
    });

    socket.on("channel:join", async (channelId, callback) => {
      try {
        const channel = await checkChannelAccess(channelId, socket.userId);
        if (!channel) {
          return callback?.({ ok: false, message: "You do not have access to this channel" });
        }

        for (const room of socket.rooms) {
          if (room.startsWith("channel:")) socket.leave(room);
        }

        socket.join(`channel:${channelId}`);
        callback?.({ ok: true });
      } catch {
        callback?.({ ok: false, message: "Could not join channel" });
      }
    });

    socket.on("channel:leave", (channelId) => {
      if (typeof channelId === "string") {
        socket.to(`channel:${channelId}`).emit("typing:changed", { userId, isTyping: false });
        socket.leave(`channel:${channelId}`);
      }
    });

    socket.on("disconnect", () => {
      const sockets = activeSocketsByUser.get(userId);
      if (!sockets) return;
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        activeSocketsByUser.delete(userId);
        userStatusByUser.delete(userId);
        socket.broadcast.emit("presence:changed", { userId, status: "offline" });
      }
    });
  });

  return io;
};

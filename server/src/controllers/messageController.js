import mongoose from "mongoose";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Workspace from "../models/Workspace.js";
import Channel from "../models/Channel.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import { sendUserEvent } from "../sse/eventHub.js";
import { canModerateMessages, getWorkspaceRole } from "../utils/permissions.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.join(__dirname, "../../uploads");

const ALLOWED_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp",
  ".mp4", ".webm", ".mp3", ".wav", ".ogg",
  ".pdf", ".txt", ".md", ".csv", ".json", ".zip",
]);

const BLOCKED_MIME_PREFIXES = [
  "text/html",
  "application/xhtml",
  "image/svg",
  "text/javascript",
  "application/javascript",
  "application/x-msdownload",
];

const checkChannelAccess = async (channel, userId) => {
  if (channel.type === "dm") {
    return channel.recipients?.some((id) => String(id) === String(userId));
  }
  return Boolean(await Workspace.exists({ _id: channel.workspace, members: userId }));
};

const serializeMessage = (m) => ({
  _id: m._id,
  content: m.content,
  attachments: m.attachments || [],
  channel: m.channel,
  editedAt: m.editedAt || null,
  pinned: Boolean(m.pinned),
  pinnedAt: m.pinnedAt || null,
  replyTo: m.replyTo
    ? {
        _id: m.replyTo._id,
        content: m.replyTo.content || "",
        hasAttachment: Boolean(m.replyTo.attachments?.length),
        author: m.replyTo.author
          ? {
              _id: m.replyTo.author._id,
              username: m.replyTo.author.username,
            }
          : null,
      }
    : null,
  author: m.author
    ? {
        _id: m.author._id,
        username: m.author.username,
      }
    : null,
  reactions: m.reactions || [],
  createdAt: m.createdAt,
});

const populateMessageDoc = async (doc) => {
  await doc.populate("author", "username");
  await doc.populate({
    path: "replyTo",
    select: "content author attachments",
    populate: { path: "author", select: "username" },
  });
  return doc;
};

export const listMessages = async (req, res) => {
  try {
    const { channelId } = req.params;
    if (!mongoose.isValidObjectId(channelId)) return res.status(400).json({ message: "Invalid channel ID" });
    const channel = await Channel.findById(channelId).select("workspace name type recipients");
    if (!channel) return res.status(404).json({ message: "Channel not found" });
    const isMember = await checkChannelAccess(channel, req.userId);
    if (!isMember) return res.status(403).json({ message: "You do not have access to this channel" });

    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 40, 1), 100);
    const filter = { channel: channelId };

    if (typeof req.query.before === "string" && req.query.before) {
      const beforeDate = new Date(req.query.before);
      if (!Number.isNaN(beforeDate.getTime())) {
        filter.createdAt = { $lt: beforeDate };
      }
    }

    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.content = { $regex: escaped, $options: "i" };
    }

    const rawMessages = await Message.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .populate("author", "username")
      .populate({
        path: "replyTo",
        select: "content author attachments",
        populate: { path: "author", select: "username" },
      })
      .lean();

    const hasMore = rawMessages.length > limit;
    const slice = hasMore ? rawMessages.slice(0, limit) : rawMessages;

    return res.json({
      messages: slice.reverse().map(serializeMessage),
      hasMore,
    });
  } catch (error) {
    console.error("listMessages:", error);
    return res.status(500).json({ message: "Could not load messages" });
  }
};

export const listPinnedMessages = async (req, res) => {
  try {
    const { channelId } = req.params;
    if (!mongoose.isValidObjectId(channelId)) return res.status(400).json({ message: "Invalid channel ID" });
    const channel = await Channel.findById(channelId).select("workspace name type recipients");
    if (!channel) return res.status(404).json({ message: "Channel not found" });
    const isMember = await checkChannelAccess(channel, req.userId);
    if (!isMember) return res.status(403).json({ message: "You do not have access to this channel" });

    const pins = await Message.find({ channel: channelId, pinned: true })
      .sort({ pinnedAt: -1, createdAt: -1 })
      .limit(50)
      .populate("author", "username")
      .populate({
        path: "replyTo",
        select: "content author attachments",
        populate: { path: "author", select: "username" },
      })
      .lean();

    return res.json({ pins: pins.map(serializeMessage) });
  } catch (error) {
    console.error("listPinnedMessages:", error);
    return res.status(500).json({ message: "Could not load pinned messages" });
  }
};

export const createMessage = async (req, res) => {
  try {
    const { channelId } = req.params;
    if (!mongoose.isValidObjectId(channelId)) return res.status(400).json({ message: "Invalid channel ID" });
    const content = typeof req.body.content === "string" ? req.body.content.trim() : "";
    const attachments = Array.isArray(req.body.attachments) ? req.body.attachments : [];

    if (!content && attachments.length === 0) {
      return res.status(400).json({ message: "Message cannot be empty" });
    }
    if (content.length > 4000) {
      return res.status(400).json({ message: "Message must be 4,000 characters or fewer" });
    }

    const channel = await Channel.findById(channelId).select("workspace name type recipients");
    if (!channel) return res.status(404).json({ message: "Channel not found" });
    const isMember = await checkChannelAccess(channel, req.userId);
    if (!isMember) return res.status(403).json({ message: "You do not have access to this channel" });

    let validReplyId = null;
    if (req.body.replyTo && mongoose.isValidObjectId(req.body.replyTo)) {
      const parentMsg = await Message.findOne({ _id: req.body.replyTo, channel: channelId }).select("_id").lean();
      if (parentMsg) validReplyId = parentMsg._id;
    }

    const message = await Message.create({
      content,
      attachments,
      channel: channelId,
      author: req.userId,
      replyTo: validReplyId,
    });

    await Channel.updateOne({ _id: channelId }, { $set: { updatedAt: new Date() } });
    await populateMessageDoc(message);
    const payload = serializeMessage(message);

    const io = req.app.get("io");
    io?.to(`channel:${channelId}`).emit("message:new", payload);

    if (channel.type === "dm") {
      const otherRecipient = channel.recipients?.find((id) => String(id) !== String(req.userId));
      if (otherRecipient) {
        sendUserEvent(otherRecipient, "notification", {
          type: "dm_message",
          title: `Direct message from @${payload.author.username}`,
          message: (content || (attachments.length ? "Sent an attachment" : "New message")).slice(0, 120),
          channelId: String(channelId),
          senderId: String(req.userId),
          senderUsername: payload.author.username,
          createdAt: new Date().toISOString(),
        });
      }
    } else if (channel.workspace) {
      // Detect @username mentions among workspace members
      const mentionedUserIds = new Set();
      if (content.includes("@")) {
        const workspace = await Workspace.findById(channel.workspace)
          .populate("members", "username")
          .lean();
        const lowerContent = content.toLowerCase();
        for (const member of workspace?.members || []) {
          if (String(member._id) === String(req.userId)) continue;
          const handle = `@${(member.username || "").toLowerCase()}`;
          if (handle.length > 1 && lowerContent.includes(handle)) {
            mentionedUserIds.add(String(member._id));
            sendUserEvent(member._id, "notification", {
              type: "mention",
              title: `@${payload.author.username} mentioned you in #${channel.name}`,
              message: content.slice(0, 120),
              workspaceId: String(channel.workspace),
              channelId: String(channelId),
              channelName: channel.name,
              createdAt: new Date().toISOString(),
            });
          }
        }
      }

      // Notify remaining workspace members
      const workspace = await Workspace.findById(channel.workspace).select("members").lean();
      for (const memberId of workspace?.members || []) {
        const mid = String(memberId);
        if (mid === String(req.userId) || mentionedUserIds.has(mid)) continue;
        sendUserEvent(memberId, "notification", {
          type: "new_message",
          title: `New message in #${channel.name}`,
          message: `${payload.author.username}: ${(content || "Sent an attachment").slice(0, 100)}`,
          workspaceId: String(channel.workspace),
          channelId: String(channelId),
          channelName: channel.name,
          createdAt: new Date().toISOString(),
        });
      }
    }

    return res.status(201).json({ message: payload });
  } catch (error) {
    console.error("createMessage:", error);
    return res.status(500).json({ message: "Could not send message" });
  }
};

export const updateMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "Invalid message ID" });
    }
    const content = typeof req.body.content === "string" ? req.body.content.trim() : "";
    if (content.length > 4000) {
      return res.status(400).json({ message: "Message must be 4,000 characters or fewer" });
    }

    const message = await Message.findById(messageId);
    if (!message) return res.status(404).json({ message: "Message not found" });

    if (String(message.author) !== String(req.userId)) {
      return res.status(403).json({ message: "You can only edit your own messages" });
    }

    if (!content && (!message.attachments || message.attachments.length === 0)) {
      return res.status(400).json({ message: "Message cannot be empty" });
    }

    message.content = content;
    message.editedAt = new Date();
    await message.save();
    await populateMessageDoc(message);

    const payload = serializeMessage(message);
    const io = req.app.get("io");
    io?.to(`channel:${message.channel}`).emit("message:updated", payload);

    return res.json({ message: payload });
  } catch (error) {
    console.error("updateMessage:", error);
    return res.status(500).json({ message: "Could not edit message" });
  }
};

export const deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "Invalid message ID" });
    }

    const message = await Message.findById(messageId);
    if (!message) return res.status(404).json({ message: "Message not found" });

    const channel = await Channel.findById(message.channel).select("workspace type recipients");
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    const isAuthor = String(message.author) === String(req.userId);
    let canDelete = isAuthor;

    if (!canDelete && channel.workspace) {
      const workspace = await Workspace.findOne({ _id: channel.workspace, members: req.userId });
      const role = getWorkspaceRole(workspace, req.userId);
      canDelete = canModerateMessages(role);
    }

    if (!canDelete) {
      return res.status(403).json({ message: "You do not have permission to delete this message" });
    }

    // Best-effort cleanup of local uploaded files attached to this message
    for (const att of message.attachments || []) {
      if (typeof att.url === "string" && att.url.includes("/uploads/")) {
        const fname = path.basename(att.url.split("/uploads/").pop() || "");
        if (fname && !fname.includes("..")) {
          await fs.unlink(path.join(uploadsDir, fname)).catch(() => {});
        }
      }
    }

    const channelId = String(message.channel);
    await Message.deleteOne({ _id: messageId });

    const io = req.app.get("io");
    io?.to(`channel:${channelId}`).emit("message:deleted", {
      messageId: String(messageId),
      channelId,
    });

    return res.json({ message: "Message deleted", messageId: String(messageId), channelId });
  } catch (error) {
    console.error("deleteMessage:", error);
    return res.status(500).json({ message: "Could not delete message" });
  }
};

export const togglePinMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "Invalid message ID" });
    }

    const message = await Message.findById(messageId);
    if (!message) return res.status(404).json({ message: "Message not found" });

    const channel = await Channel.findById(message.channel).select("workspace type recipients");
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    const isMember = await checkChannelAccess(channel, req.userId);
    if (!isMember) return res.status(403).json({ message: "You do not have access to this channel" });

    if (channel.workspace) {
      const workspace = await Workspace.findOne({ _id: channel.workspace, members: req.userId });
      const role = getWorkspaceRole(workspace, req.userId);
      if (!canModerateMessages(role)) {
        return res.status(403).json({ message: "Only owners, admins, and moderators can pin messages" });
      }
    }

    message.pinned = !message.pinned;
    message.pinnedBy = message.pinned ? req.userId : null;
    message.pinnedAt = message.pinned ? new Date() : null;
    await message.save();
    await populateMessageDoc(message);

    const payload = serializeMessage(message);
    const io = req.app.get("io");
    io?.to(`channel:${message.channel}`).emit("message:pinned", {
      messageId: String(message._id),
      channelId: String(message.channel),
      pinned: message.pinned,
      message: payload,
    });

    return res.json({ pinned: message.pinned, message: payload });
  } catch (error) {
    console.error("togglePinMessage:", error);
    return res.status(500).json({ message: "Could not toggle message pin" });
  }
};

export const toggleReaction = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "Invalid message ID" });
    }
    if (!emoji || typeof emoji !== "string") {
      return res.status(400).json({ message: "Emoji is required" });
    }

    const message = await Message.findById(messageId);
    if (!message) return res.status(404).json({ message: "Message not found" });

    const channel = await Channel.findById(message.channel).select("workspace type recipients");
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    const isMember = await checkChannelAccess(channel, req.userId);
    if (!isMember) return res.status(403).json({ message: "You do not have access to this channel" });

    if (!message.reactions) {
      message.reactions = [];
    }

    const reactionGroup = message.reactions.find((r) => r.emoji === emoji);

    if (reactionGroup) {
      const userIndex = reactionGroup.users.findIndex(
        (id) => String(id) === String(req.userId)
      );
      if (userIndex > -1) {
        reactionGroup.users.splice(userIndex, 1);
        if (reactionGroup.users.length === 0) {
          message.reactions = message.reactions.filter((r) => r.emoji !== emoji);
        }
      } else {
        reactionGroup.users.push(req.userId);
      }
    } else {
      message.reactions.push({
        emoji,
        users: [req.userId],
      });
    }

    await message.save();

    const io = req.app.get("io");
    io?.to(`channel:${message.channel}`).emit("message:reaction", {
      messageId: String(message._id),
      channelId: String(message.channel),
      reactions: message.reactions,
    });

    return res.json({ messageId: message._id, reactions: message.reactions });
  } catch (error) {
    console.error("toggleReaction:", error);
    return res.status(500).json({ message: "Could not update reaction" });
  }
};

export const getOrCreateDMChannel = async (req, res) => {
  try {
    const { recipientId } = req.params;
    if (!mongoose.isValidObjectId(recipientId)) {
      return res.status(400).json({ message: "Invalid recipient ID" });
    }
    if (String(recipientId) === String(req.userId)) {
      return res.status(400).json({ message: "You cannot start a direct message with yourself" });
    }

    const recipient = await User.findById(recipientId).select("username email bio");
    if (!recipient) return res.status(404).json({ message: "Recipient user not found" });

    let channel = await Channel.findOne({
      type: "dm",
      recipients: { $all: [req.userId, recipientId], $size: 2 },
    }).populate("recipients", "username email bio");

    if (!channel) {
      channel = await Channel.create({
        name: `dm-${recipient.username.toLowerCase()}`,
        type: "dm",
        workspace: null,
        recipients: [req.userId, recipientId],
        createdBy: req.userId,
      });
      channel = await channel.populate("recipients", "username email bio");
    }

    return res.json({ channel });
  } catch (error) {
    console.error("getOrCreateDMChannel error:", error);
    return res.status(500).json({ message: "Could not open direct message" });
  }
};

export const listDMs = async (req, res) => {
  try {
    const channels = await Channel.find({
      type: "dm",
      recipients: req.userId,
    })
      .populate("recipients", "username email bio")
      .sort({ updatedAt: -1 })
      .lean();

    const dmsWithMeta = await Promise.all(
      channels.map(async (c) => {
        const otherUser = c.recipients.find((u) => String(u._id) !== String(req.userId));
        const lastMsg = await Message.findOne({ channel: c._id })
          .sort({ createdAt: -1 })
          .populate("author", "username")
          .lean();

        return {
          id: c._id,
          name: otherUser?.username || "Direct Message",
          recipient: otherUser
            ? {
                id: otherUser._id,
                username: otherUser.username,
                email: otherUser.email,
                bio: otherUser.bio || "",
              }
            : null,
          preview: lastMsg?.content
            ? `${String(lastMsg.author?._id) === String(req.userId) ? "You: " : ""}${lastMsg.content}`
            : lastMsg?.attachments?.length
            ? "📎 Attachment"
            : "No messages yet",
          time: lastMsg
            ? new Date(lastMsg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            : "",
          updatedAt: lastMsg?.createdAt || c.updatedAt,
        };
      })
    );

    dmsWithMeta.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));

    return res.json({ dms: dmsWithMeta });
  } catch (error) {
    console.error("listDMs error:", error);
    return res.status(500).json({ message: "Could not fetch direct messages" });
  }
};

export const uploadAttachment = async (req, res) => {
  try {
    const { filename, contentType, data } = req.body;
    if (!data || !filename || typeof filename !== "string") {
      return res.status(400).json({ message: "File data and filename are required" });
    }

    const ext = path.extname(filename).toLowerCase();
    const mime = typeof contentType === "string" ? contentType.toLowerCase() : "application/octet-stream";

    if (
      !ALLOWED_EXTENSIONS.has(ext) ||
      BLOCKED_MIME_PREFIXES.some((blocked) => mime.startsWith(blocked))
    ) {
      return res.status(400).json({
        message: `Unsupported file type (${ext || mime}). Allowed: images (PNG, JPG, GIF, WEBP), media (MP4, WEBM, MP3, WAV, OGG), PDF, TXT, MD, CSV, JSON, ZIP.`,
      });
    }

    const base64Data = data.includes(";base64,") ? data.split(";base64,").pop() : data;
    const buffer = Buffer.from(base64Data, "base64");

    if (buffer.length === 0) {
      return res.status(400).json({ message: "Uploaded file is empty" });
    }

    if (buffer.length > 20 * 1024 * 1024) {
      return res.status(400).json({ message: "Attachment exceeds 20MB limit" });
    }

    const baseName = path.basename(filename, ext).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60) || "file";
    const safeFilename = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${baseName}${ext}`;
    const filePath = path.join(uploadsDir, safeFilename);

    await fs.writeFile(filePath, buffer);
    const prefix = process.env.SERVER_URL ? process.env.SERVER_URL.replace(/\/$/, "") : "";
    const url = `${prefix}/uploads/${safeFilename}`;

    return res.json({
      url,
      filename,
      contentType: mime,
      size: buffer.length,
    });
  } catch (error) {
    console.error("uploadAttachment error:", error);
    return res.status(500).json({ message: "Failed to upload file attachment" });
  }
};

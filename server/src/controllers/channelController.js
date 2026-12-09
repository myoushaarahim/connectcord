import mongoose from "mongoose";
import Workspace from "../models/Workspace.js";
import Channel from "../models/Channel.js";
import Message from "../models/Message.js";
import { notifyWorkspaceMembers } from "../sse/eventHub.js";
import { canManageChannels, getWorkspaceRole } from "../utils/permissions.js";

export const listChannels = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId)) return res.status(400).json({ message: "Invalid workspace ID" });
    const isMember = await Workspace.exists({ _id: workspaceId, members: req.userId });
    if (!isMember) return res.status(404).json({ message: "Workspace not found" });
    const channels = await Channel.find({ workspace: workspaceId }).sort({ createdAt: 1 });
    return res.json({ channels });
  } catch (error) {
    console.error("listChannels:", error);
    return res.status(500).json({ message: "Could not load channels" });
  }
};

export const createChannel = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId)) return res.status(400).json({ message: "Invalid workspace ID" });
    const workspace = await Workspace.findOne({ _id: workspaceId, members: req.userId });
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });

    const role = getWorkspaceRole(workspace, req.userId);
    if (!canManageChannels(role)) {
      return res.status(403).json({ message: "Only workspace owners and admins can create channels" });
    }

    const name = typeof req.body.name === "string"
      ? req.body.name.trim().toLowerCase().replace(/\s+/g, "-")
      : "";
    const description = typeof req.body.description === "string" ? req.body.description.trim().slice(0, 250) : "";
    const type = req.body.type === "voice" ? "voice" : "text";

    if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(name)) {
      return res.status(400).json({ message: "Channel names must use 1–50 letters, numbers, or hyphens" });
    }
    const existing = await Channel.findOne({ workspace: workspaceId, name });
    if (existing) return res.status(409).json({ message: "That channel already exists" });

    const channel = await Channel.create({
      name,
      description,
      type,
      workspace: workspaceId,
      createdBy: req.userId,
    });

    void notifyWorkspaceMembers(workspaceId, req.userId, {
      type: "channel_created",
      title: type === "voice" ? "New voice channel" : "New channel",
      message: `${type === "voice" ? "🔊 " : "#"}${channel.name} was created in ${workspace.name}`,
      workspaceId: String(workspaceId),
      channelId: String(channel._id),
      createdAt: new Date().toISOString(),
    });

    return res.status(201).json({ channel });
  } catch (error) {
    console.error("createChannel:", error);
    return res.status(500).json({ message: "Could not create channel" });
  }
};

export const updateChannel = async (req, res) => {
  try {
    const { workspaceId, channelId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId) || !mongoose.isValidObjectId(channelId)) {
      return res.status(400).json({ message: "Invalid workspace or channel ID" });
    }
    const workspace = await Workspace.findOne({ _id: workspaceId, members: req.userId });
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });

    const role = getWorkspaceRole(workspace, req.userId);
    if (!canManageChannels(role)) {
      return res.status(403).json({ message: "Only workspace owners and admins can edit channels" });
    }

    const channel = await Channel.findOne({ _id: channelId, workspace: workspaceId });
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    if (typeof req.body.name === "string") {
      const name = req.body.name.trim().toLowerCase().replace(/\s+/g, "-");
      if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(name)) {
        return res.status(400).json({ message: "Channel names must use 1–50 letters, numbers, or hyphens" });
      }
      if (name !== channel.name) {
        const duplicate = await Channel.findOne({ workspace: workspaceId, name });
        if (duplicate) return res.status(409).json({ message: "That channel name already exists" });
        channel.name = name;
      }
    }

    if (typeof req.body.description === "string") {
      channel.description = req.body.description.trim().slice(0, 250);
    }

    await channel.save();
    return res.json({ channel });
  } catch (error) {
    console.error("updateChannel:", error);
    return res.status(500).json({ message: "Could not update channel" });
  }
};

export const deleteChannel = async (req, res) => {
  try {
    const { workspaceId, channelId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId) || !mongoose.isValidObjectId(channelId)) {
      return res.status(400).json({ message: "Invalid workspace or channel ID" });
    }

    const workspace = await Workspace.findOne({ _id: workspaceId, members: req.userId });
    if (!workspace) {
      return res.status(404).json({ message: "Workspace not found or unauthorized" });
    }

    const role = getWorkspaceRole(workspace, req.userId);
    if (!canManageChannels(role)) {
      return res.status(403).json({ message: "Only workspace owners and admins can delete channels" });
    }

    const channel = await Channel.findOne({ _id: channelId, workspace: workspaceId });
    if (!channel) {
      return res.status(404).json({ message: "Channel not found in this workspace" });
    }

    if (channel.type !== "voice") {
      const textChannelCount = await Channel.countDocuments({
        workspace: workspaceId,
        type: { $ne: "voice" },
      });
      if (textChannelCount <= 1) {
        return res.status(400).json({
          message: "A workspace must keep at least one text channel.",
        });
      }
    }

    await Message.deleteMany({ channel: channelId });
    await Channel.deleteOne({ _id: channelId });

    void notifyWorkspaceMembers(workspaceId, req.userId, {
      type: "channel_deleted",
      title: "Channel deleted",
      message: `${channel.type === "voice" ? "🔊 " : "#"}${channel.name} was deleted`,
      workspaceId: String(workspaceId),
      channelId: String(channelId),
      createdAt: new Date().toISOString(),
    });

    return res.json({ message: "Channel deleted successfully", channelId });
  } catch (error) {
    console.error("deleteChannel:", error);
    return res.status(500).json({ message: "Could not delete channel" });
  }
};

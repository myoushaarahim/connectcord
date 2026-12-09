import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import Workspace from "../models/Workspace.js";
import Channel from "../models/Channel.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import { notifyWorkspaceMembers, sendUserEvent } from "../sse/eventHub.js";
import {
  canAssignRole,
  canKickMember,
  canManageWorkspace,
  getWorkspaceRole,
} from "../utils/permissions.js";

const generateInviteCode = () => randomBytes(4).toString("hex").toUpperCase();

export const listWorkspaces = async (req, res) => {
  try {
    const workspaces = await Workspace.find({ members: req.userId })
      .sort({ updatedAt: -1 })
      .select("name description owner members memberRoles inviteCode createdAt updatedAt");
    await Promise.all(
      workspaces.map(async (workspace) => {
        if (!workspace.inviteCode) {
          workspace.inviteCode = generateInviteCode();
          await workspace.save();
        }
      })
    );
    return res.json({ workspaces });
  } catch (error) {
    console.error("listWorkspaces:", error);
    return res.status(500).json({ message: "Could not load workspaces" });
  }
};

export const createWorkspace = async (req, res) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const description = typeof req.body.description === "string" ? req.body.description.trim() : "";
    if (!name) return res.status(400).json({ message: "Workspace name is required" });
    if (name.length > 60) return res.status(400).json({ message: "Workspace name must be 60 characters or fewer" });

    const workspace = await Workspace.create({
      name,
      description: description.slice(0, 300),
      owner: req.userId,
      members: [req.userId],
      memberRoles: [],
      inviteCode: generateInviteCode(),
    });

    await Channel.insertMany([
      {
        name: "general",
        type: "text",
        description: "General workspace discussion",
        workspace: workspace._id,
        createdBy: req.userId,
      },
      {
        name: "voice-lounge",
        type: "voice",
        description: "Drop-in voice, video & screen sharing",
        workspace: workspace._id,
        createdBy: req.userId,
      },
    ]);

    return res.status(201).json({ workspace });
  } catch (error) {
    console.error("createWorkspace:", error);
    return res.status(500).json({ message: "Could not create workspace" });
  }
};

export const joinWorkspace = async (req, res) => {
  try {
    const inviteCode =
      typeof req.body.inviteCode === "string" ? req.body.inviteCode.trim().toUpperCase() : "";
    if (!inviteCode) return res.status(400).json({ message: "Enter a workspace invite code" });

    const workspace = await Workspace.findOne({ inviteCode });
    if (!workspace) return res.status(404).json({ message: "Workspace invite code not found" });

    const alreadyMember = workspace.members.some(
      (memberId) => String(memberId) === String(req.userId)
    );
    if (!alreadyMember) {
      workspace.members.push(req.userId);
      workspace.memberRoles = (workspace.memberRoles || []).filter(
        (r) => String(r.user) !== String(req.userId)
      );
      workspace.memberRoles.push({ user: req.userId, role: "member" });
      await workspace.save();

      const joiner = await User.findById(req.userId).select("username").lean();
      void notifyWorkspaceMembers(workspace._id, req.userId, {
        type: "member_joined",
        title: `Member joined ${workspace.name}`,
        message: `${joiner?.username || "A new member"} joined the workspace`,
        workspaceId: String(workspace._id),
        createdAt: new Date().toISOString(),
      });
    }

    return res.json({ workspace, alreadyMember });
  } catch (error) {
    console.error("joinWorkspace:", error);
    return res.status(500).json({ message: "Could not join workspace" });
  }
};

export const getWorkspace = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.workspaceId)) {
      return res.status(400).json({ message: "Invalid workspace ID" });
    }
    const workspace = await Workspace.findOne({
      _id: req.params.workspaceId,
      members: req.userId,
    })
      .populate("owner", "username")
      .populate("members", "username email bio");
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });
    const channels = await Channel.find({ workspace: workspace._id }).sort({ createdAt: 1 });
    const myRole = getWorkspaceRole(workspace, req.userId);
    return res.json({ workspace, channels, myRole });
  } catch (error) {
    console.error("getWorkspace:", error);
    return res.status(500).json({ message: "Could not load workspace" });
  }
};

export const updateWorkspace = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId)) {
      return res.status(400).json({ message: "Invalid workspace ID" });
    }
    const workspace = await Workspace.findOne({ _id: workspaceId, members: req.userId });
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });

    const role = getWorkspaceRole(workspace, req.userId);
    if (!canManageWorkspace(role)) {
      return res.status(403).json({ message: "Only workspace owners and admins can edit workspace settings" });
    }

    if (typeof req.body.name === "string") {
      const name = req.body.name.trim();
      if (!name || name.length > 60) {
        return res.status(400).json({ message: "Workspace name must be 1–60 characters" });
      }
      workspace.name = name;
    }

    if (typeof req.body.description === "string") {
      workspace.description = req.body.description.trim().slice(0, 300);
    }

    await workspace.save();

    void notifyWorkspaceMembers(workspaceId, req.userId, {
      type: "workspace_updated",
      title: "Workspace updated",
      message: `Settings for "${workspace.name}" were updated`,
      workspaceId: String(workspaceId),
      createdAt: new Date().toISOString(),
    });

    return res.json({ workspace });
  } catch (error) {
    console.error("updateWorkspace:", error);
    return res.status(500).json({ message: "Could not update workspace" });
  }
};

export const regenerateInviteCode = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId)) {
      return res.status(400).json({ message: "Invalid workspace ID" });
    }
    const workspace = await Workspace.findOne({ _id: workspaceId, members: req.userId });
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });

    const role = getWorkspaceRole(workspace, req.userId);
    if (!canManageWorkspace(role)) {
      return res.status(403).json({ message: "Only workspace owners and admins can rotate invite codes" });
    }

    workspace.inviteCode = generateInviteCode();
    await workspace.save();

    return res.json({ inviteCode: workspace.inviteCode, workspace });
  } catch (error) {
    console.error("regenerateInviteCode:", error);
    return res.status(500).json({ message: "Could not regenerate invite code" });
  }
};

export const leaveWorkspace = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId)) {
      return res.status(400).json({ message: "Invalid workspace ID" });
    }
    const workspace = await Workspace.findOne({ _id: workspaceId, members: req.userId });
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });

    if (String(workspace.owner) === String(req.userId)) {
      return res.status(400).json({
        message: "Workspace owners cannot leave their own workspace. Delete it or transfer ownership instead.",
      });
    }

    workspace.members = workspace.members.filter((id) => String(id) !== String(req.userId));
    workspace.memberRoles = (workspace.memberRoles || []).filter(
      (r) => String(r.user) !== String(req.userId)
    );
    await workspace.save();

    const leaver = await User.findById(req.userId).select("username").lean();
    void notifyWorkspaceMembers(workspaceId, req.userId, {
      type: "member_left",
      title: `Member left ${workspace.name}`,
      message: `${leaver?.username || "A member"} left the workspace`,
      workspaceId: String(workspaceId),
      createdAt: new Date().toISOString(),
    });

    return res.json({ message: "Left workspace", workspaceId });
  } catch (error) {
    console.error("leaveWorkspace:", error);
    return res.status(500).json({ message: "Could not leave workspace" });
  }
};

export const updateMemberRole = async (req, res) => {
  try {
    const { workspaceId, memberId } = req.params;
    const { role: nextRole } = req.body;
    if (!mongoose.isValidObjectId(workspaceId) || !mongoose.isValidObjectId(memberId)) {
      return res.status(400).json({ message: "Invalid workspace or member ID" });
    }

    const workspace = await Workspace.findOne({ _id: workspaceId, members: req.userId });
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });

    const isTargetMember = workspace.members.some((id) => String(id) === String(memberId));
    if (!isTargetMember) return res.status(404).json({ message: "Member not found in workspace" });

    const actorRole = getWorkspaceRole(workspace, req.userId);
    const targetCurrentRole = getWorkspaceRole(workspace, memberId);

    if (!canAssignRole(actorRole, targetCurrentRole, nextRole)) {
      return res.status(403).json({ message: "You do not have permission to assign that role" });
    }

    workspace.memberRoles = (workspace.memberRoles || []).filter(
      (r) => String(r.user) !== String(memberId)
    );
    if (nextRole !== "member") {
      workspace.memberRoles.push({ user: memberId, role: nextRole });
    }
    await workspace.save();

    sendUserEvent(memberId, "notification", {
      type: "role_updated",
      title: `Role updated in ${workspace.name}`,
      message: `Your role is now ${nextRole.toUpperCase()}`,
      workspaceId: String(workspaceId),
      createdAt: new Date().toISOString(),
    });

    void notifyWorkspaceMembers(workspaceId, req.userId, {
      type: "role_updated",
      title: "Member role updated",
      message: `A member's role was updated to ${nextRole.toUpperCase()}`,
      workspaceId: String(workspaceId),
      createdAt: new Date().toISOString(),
    });

    return res.json({ message: "Role updated", memberId, role: nextRole, memberRoles: workspace.memberRoles });
  } catch (error) {
    console.error("updateMemberRole:", error);
    return res.status(500).json({ message: "Could not update member role" });
  }
};

export const kickMember = async (req, res) => {
  try {
    const { workspaceId, memberId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId) || !mongoose.isValidObjectId(memberId)) {
      return res.status(400).json({ message: "Invalid workspace or member ID" });
    }
    if (String(memberId) === String(req.userId)) {
      return res.status(400).json({ message: "Use Leave Workspace to remove yourself" });
    }

    const workspace = await Workspace.findOne({ _id: workspaceId, members: req.userId });
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });

    const isTargetMember = workspace.members.some((id) => String(id) === String(memberId));
    if (!isTargetMember) return res.status(404).json({ message: "Member not found in workspace" });

    const actorRole = getWorkspaceRole(workspace, req.userId);
    const targetRole = getWorkspaceRole(workspace, memberId);

    if (!canKickMember(actorRole, targetRole)) {
      return res.status(403).json({ message: "You do not have permission to kick this member" });
    }

    workspace.members = workspace.members.filter((id) => String(id) !== String(memberId));
    workspace.memberRoles = (workspace.memberRoles || []).filter(
      (r) => String(r.user) !== String(memberId)
    );
    await workspace.save();

    const kickedUser = await User.findById(memberId).select("username").lean();

    sendUserEvent(memberId, "notification", {
      type: "member_kicked",
      title: `Removed from ${workspace.name}`,
      message: `You were removed from "${workspace.name}"`,
      workspaceId: String(workspaceId),
      createdAt: new Date().toISOString(),
    });

    void notifyWorkspaceMembers(workspaceId, req.userId, {
      type: "member_left",
      title: `Member removed from ${workspace.name}`,
      message: `${kickedUser?.username || "A member"} was removed from the workspace`,
      workspaceId: String(workspaceId),
      createdAt: new Date().toISOString(),
    });

    return res.json({ message: "Member removed", memberId });
  } catch (error) {
    console.error("kickMember:", error);
    return res.status(500).json({ message: "Could not remove member" });
  }
};

export const deleteWorkspace = async (req, res) => {
  try {
    const { workspaceId } = req.params;
    if (!mongoose.isValidObjectId(workspaceId)) {
      return res.status(400).json({ message: "Invalid workspace ID" });
    }

    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      return res.status(404).json({ message: "Workspace not found" });
    }

    if (String(workspace.owner) !== String(req.userId)) {
      return res.status(403).json({ message: "Only the workspace owner can delete this workspace" });
    }

    const channels = await Channel.find({ workspace: workspaceId }).select("_id");
    const channelIds = channels.map((c) => c._id);

    if (channelIds.length > 0) {
      await Message.deleteMany({ channel: { $in: channelIds } });
    }

    await Channel.deleteMany({ workspace: workspaceId });

    void notifyWorkspaceMembers(workspaceId, req.userId, {
      type: "workspace_deleted",
      title: "Workspace deleted",
      message: `"${workspace.name}" was deleted by its owner`,
      workspaceId: String(workspaceId),
      createdAt: new Date().toISOString(),
    });

    await Workspace.deleteOne({ _id: workspaceId });

    return res.json({ message: "Workspace deleted successfully", workspaceId });
  } catch (error) {
    console.error("deleteWorkspace:", error);
    return res.status(500).json({ message: "Could not delete workspace" });
  }
};

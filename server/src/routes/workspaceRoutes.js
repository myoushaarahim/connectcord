import express from "express";
import {
  createWorkspace,
  deleteWorkspace,
  getWorkspace,
  joinWorkspace,
  kickMember,
  leaveWorkspace,
  listWorkspaces,
  regenerateInviteCode,
  updateMemberRole,
  updateWorkspace,
} from "../controllers/workspaceController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();
router.use(requireAuth);
router.get("/", listWorkspaces);
router.post("/", createWorkspace);
router.post("/join", joinWorkspace);
router.get("/:workspaceId", getWorkspace);
router.patch("/:workspaceId", updateWorkspace);
router.post("/:workspaceId/invite-code", regenerateInviteCode);
router.post("/:workspaceId/leave", leaveWorkspace);
router.patch("/:workspaceId/members/:memberId/role", updateMemberRole);
router.delete("/:workspaceId/members/:memberId", kickMember);
router.delete("/:workspaceId", deleteWorkspace);

export default router;

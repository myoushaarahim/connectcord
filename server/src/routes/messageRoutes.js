import express from "express";
import {
  createMessage,
  deleteMessage,
  getOrCreateDMChannel,
  listDMs,
  listMessages,
  listPinnedMessages,
  togglePinMessage,
  toggleReaction,
  updateMessage,
  uploadAttachment,
} from "../controllers/messageController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { createRateLimiter } from "../middleware/rateLimit.js";

const router = express.Router();
router.use(requireAuth);

const uploadLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 25,
  message: "Upload rate limit reached. Please wait a moment before uploading more files.",
});

router.post("/upload", uploadLimiter, uploadAttachment);
router.get("/dms", listDMs);
router.get("/dm/:recipientId", getOrCreateDMChannel);
router.get("/channels/:channelId/pins", listPinnedMessages);
router.get("/channels/:channelId", listMessages);
router.post("/channels/:channelId", createMessage);
router.patch("/:messageId", updateMessage);
router.delete("/:messageId", deleteMessage);
router.post("/:messageId/pin", togglePinMessage);
router.post("/:messageId/reactions", toggleReaction);

export default router;

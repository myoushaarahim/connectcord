import express from "express";
import { createChannel, deleteChannel, listChannels, updateChannel } from "../controllers/channelController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router({ mergeParams: true });
router.use(requireAuth);
router.get("/", listChannels);
router.post("/", createChannel);
router.patch("/:channelId", updateChannel);
router.delete("/:channelId", deleteChannel);

export default router;

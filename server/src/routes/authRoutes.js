import express from "express";
import {
  registerUser,
  loginUser,
  getCurrentUser,
  listUsers,
  updateProfile,
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { createRateLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

const authLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: "Too many authentication attempts. Please wait a minute and try again.",
});

router.post("/register", authLimiter, registerUser);
router.post("/login", authLimiter, loginUser);
router.get("/me", requireAuth, getCurrentUser);
router.patch("/profile", requireAuth, updateProfile);
router.get("/users", requireAuth, listUsers);

export default router;

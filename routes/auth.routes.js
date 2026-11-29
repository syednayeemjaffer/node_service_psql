import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  getMe,
  login,
  logout,
  requestRegistrationOtp,
  refresh,
  register,
} from "../controllers/auth.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import {
  googleCallback,
  startGoogleOAuth,
} from "../controllers/google-auth.controller.js";

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many attempts. Try again later.",
  },
});

// POST /api/auth/register
router.post("/request-registration-otp", authLimiter, requestRegistrationOtp);
router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);
router.post("/refresh", refresh);
router.post("/logout", logout);

router.get("/me", authenticate, getMe);

router.get("/google", authLimiter, startGoogleOAuth);
router.get("/google/callback", googleCallback);

export default router;

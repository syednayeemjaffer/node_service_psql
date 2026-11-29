import { Router } from "express";
import {
  cancelOrder,
  getMyOrders,
  placeOrder,
} from "../controllers/order.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";

const router = Router();

// All order routes require a valid access token.
router.use(authenticate);

router.post("/", placeOrder);
router.get("/", getMyOrders);
router.patch("/:id/cancel", cancelOrder);

export default router;
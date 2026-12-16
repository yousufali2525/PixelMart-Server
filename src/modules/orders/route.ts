import { Router } from "express";
import { verifyAdmin, verifyBuyer } from "../../middlewares";
import {
  adminGetOrder,
  adminListOrders,
  adminListPayments,
  cancelOrder,
  checkout,
  downloadProduct,
  getMyOrder,
  listDownloads,
  listMyOrders,
  verifyPayment,
} from "./controller";

const router = Router();

router.get("/admin/all", verifyAdmin, adminListOrders);
router.get("/admin/payments", verifyAdmin, adminListPayments);
router.get("/admin/:id", verifyAdmin, adminGetOrder);

router.post("/checkout", verifyBuyer, checkout);
router.get("/verify", verifyBuyer, verifyPayment);
router.get("/my", verifyBuyer, listMyOrders);
router.get("/my/:id", verifyBuyer, getMyOrder);
router.get("/downloads", verifyBuyer, listDownloads);
router.get("/download/:productId", verifyBuyer, downloadProduct);
router.patch("/:id/cancel", verifyBuyer, cancelOrder);

export default router;
import { Router } from "express";
import { verifyAdmin, verifyBuyer, verifySeller } from "../../middlewares";
import {
  adminListReviews,
  adminRemoveReview,
  createReview,
  deleteReview,
  getLatestReviews,
  getProductReviews,
  listMyReviews,
  listSellerReviews,
  updateReview,
} from "./controller";

const router = Router();

router.get("/latest", getLatestReviews);
router.get("/product/:productId", getProductReviews);

router.get("/my", verifyBuyer, listMyReviews);
router.post("/product/:productId", verifyBuyer, createReview);
router.patch("/:id", verifyBuyer, updateReview);
router.delete("/:id", verifyBuyer, deleteReview);

router.get("/seller", verifySeller, listSellerReviews);

router.get("/admin/all", verifyAdmin, adminListReviews);
router.delete("/admin/:id", verifyAdmin, adminRemoveReview);
router.patch("/admin/:id/remove", verifyAdmin, adminRemoveReview);

export default router;
import { Router } from "express";
import { verifyAdmin, verifyBuyer, verifySeller } from "../../middlewares";
import {
  approveApplication,
  getApplication,
  getMyApplication,
  getPublicSellerProfile,
  getSellerEarnings,
  listApplications,
  listSellerSales,
  rejectApplication,
  submitApplication,
} from "./controller";

const router = Router();

router.post("/apply", verifyBuyer, submitApplication);
router.get("/application", verifyBuyer, getMyApplication);

router.get("/sales", verifySeller, listSellerSales);
router.get("/earnings", verifySeller, getSellerEarnings);

router.get("/applications", verifyAdmin, listApplications);
router.get("/applications/:id", verifyAdmin, getApplication);
router.patch("/applications/:id/approve", verifyAdmin, approveApplication);
router.patch("/applications/:id/reject", verifyAdmin, rejectApplication);

router.get("/:id", getPublicSellerProfile);

export default router;
import { Router } from "express";
import { verifyAdmin, verifyBuyer, verifySeller } from "../../middlewares";
import { adminStats, buyerStats, sellerStats } from "./controller";

const router = Router();

router.get("/buyer", verifyBuyer, buyerStats);
router.get("/seller", verifySeller, sellerStats);
router.get("/admin", verifyAdmin, adminStats);

export default router;

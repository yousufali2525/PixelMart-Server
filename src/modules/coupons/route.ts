import { Router } from "express";
import { verifyAdmin } from "../../middlewares";
import { createCoupon, disableCoupon, listCoupons } from "./controller";

const router = Router();

router.use(verifyAdmin);

router.post("/", createCoupon);
router.get("/", listCoupons);
router.patch("/:code/disable", disableCoupon);

export default router;

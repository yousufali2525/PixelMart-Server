import { Router } from "express";
import { verifyBuyer } from "../../middlewares";
import {
  addToWishlist,
  listWishlist,
  removeFromWishlist,
} from "./controller";

const router = Router();

router.use(verifyBuyer);

router.get("/", listWishlist);
router.post("/:productId", addToWishlist);
router.delete("/:productId", removeFromWishlist);

export default router;

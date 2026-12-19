import { Router } from "express";
import { verifyAdmin, verifySeller } from "../../middlewares";
import { uploadProductFile } from "./upload";
import {
  adminApproveProduct,
  adminArchiveProduct,
  adminDeleteProduct,
  adminGetProduct,
  adminListProducts,
  adminRejectProduct,
  archiveMyProduct,
  compareProducts,
  createProduct,
  getCreators,
  getFeatured,
  getMyProduct,
  getProduct,
  getRecent,
  getTrending,
  getUploadLimits,
  listMyProducts,
  listProducts,
  updateMyProduct,
} from "./controller";

const router = Router();

router.get("/", listProducts);
router.get("/featured", getFeatured);
router.get("/trending", getTrending);
router.get("/recent", getRecent);
router.get("/creators", getCreators);

router.post("/compare", compareProducts);

router.post("/", verifySeller, uploadProductFile, createProduct);
router.get("/seller/limits", verifySeller, getUploadLimits);
router.get("/seller/mine", verifySeller, listMyProducts);
router.get("/seller/:id", verifySeller, getMyProduct);
router.patch("/seller/:id", verifySeller, uploadProductFile, updateMyProduct);
router.delete("/seller/:id", verifySeller, archiveMyProduct);

router.get("/admin/all", verifyAdmin, adminListProducts);
router.get("/admin/:id", verifyAdmin, adminGetProduct);
router.patch("/admin/:id/approve", verifyAdmin, adminApproveProduct);
router.patch("/admin/:id/reject", verifyAdmin, adminRejectProduct);
router.patch("/admin/:id/archive", verifyAdmin, adminArchiveProduct);
router.delete("/admin/:id", verifyAdmin, adminDeleteProduct);

router.get("/:id", getProduct);

export default router;
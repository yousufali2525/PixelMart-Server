import { Router } from "express";
import { verifyAdmin } from "../../middlewares";
import {
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
} from "./controller";

const router = Router();

router.get("/", listCategories);
router.get("/:id", getCategory);

router.post("/", verifyAdmin, createCategory);
router.patch("/:id", verifyAdmin, updateCategory);
router.put("/:id", verifyAdmin, updateCategory);
router.delete("/:id", verifyAdmin, deleteCategory);

export default router;

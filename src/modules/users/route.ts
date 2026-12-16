import { Router } from "express";
import { verifyToken, verifyAdmin } from "../../middlewares";
import {
  getCurrentUser,
  updateProfile,
  listUsers,
  getUserDetails,
  changeRole,
  blockUser,
  unblockUser,
} from "./controller";

const router = Router();

// Profile routes (authenticated users)
router.get("/me", verifyToken, getCurrentUser);
router.patch("/me", verifyToken, updateProfile);
router.put("/me", verifyToken, updateProfile);

// Admin user management routes
router.get("/", verifyAdmin, listUsers);
router.get("/:id", verifyAdmin, getUserDetails);
router.patch("/:id/role", verifyAdmin, changeRole);
router.post("/:id/block", verifyAdmin, blockUser);
router.patch("/:id/block", verifyAdmin, blockUser);
router.post("/:id/unblock", verifyAdmin, unblockUser);
router.patch("/:id/unblock", verifyAdmin, unblockUser);

export default router;

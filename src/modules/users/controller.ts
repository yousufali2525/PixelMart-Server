import { Request, Response } from "express";
import {
  getCurrentUserService,
  updateProfileService,
  listUsersService,
  getUserDetailsService,
  changeUserRoleService,
  setUsersStatusService,
} from "./service";

export const getCurrentUser = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }
  const user = await getCurrentUserService(userId);
  res.status(200).json({ success: true, data: user });
};

export const updateProfile = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  // Ensure role and status cannot be updated by user profile update
  const { role, status, _id, id, email, ...allowed } = req.body || {};

  const updated = await updateProfileService(userId, allowed);
  res.status(200).json({ success: true, data: updated, message: "Profile updated successfully" });
};

export const listUsers = async (req: Request, res: Response): Promise<void> => {
  const { page, limit, search, role, status } = req.query;
  const result = await listUsersService({
    page: page ? Number(page) : undefined,
    limit: limit ? Number(limit) : undefined,
    search: search ? String(search) : undefined,
    role: role ? String(role) : undefined,
    status: status ? String(status) : undefined,
  });
  res.status(200).json({ success: true, ...result });
};

export const getUserDetails = async (req: Request, res: Response): Promise<void> => {
  const targetId = String(req.params.id || "");
  const user = await getUserDetailsService(targetId);
  res.status(200).json({ success: true, data: user });
};

export const changeRole = async (req: Request, res: Response): Promise<void> => {
  const adminId = req.user?.id;
  const targetId = String(req.params.id || "");
  const { role } = req.body || {};

  if (!adminId) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }
  if (!role || !["admin", "seller", "buyer"].includes(role)) {
    res.status(400).json({ success: false, message: "Valid role (admin, seller, buyer) is required" });
    return;
  }

  const updated = await changeUserRoleService(adminId, targetId, role);
  res.status(200).json({ success: true, data: updated, message: "User role updated successfully" });
};

export const blockUser = async (req: Request, res: Response): Promise<void> => {
  const adminId = req.user?.id;
  const targetId = String(req.params.id || "");

  if (!adminId) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  const updated = await setUsersStatusService(adminId, targetId, "blocked");
  res.status(200).json({ success: true, data: updated, message: "User blocked successfully" });
};

export const unblockUser = async (req: Request, res: Response): Promise<void> => {
  const adminId = req.user?.id;
  const targetId = String(req.params.id || "");

  if (!adminId) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  const updated = await setUsersStatusService(adminId, targetId, "active");
  res.status(200).json({ success: true, data: updated, message: "User unblocked successfully" });
};

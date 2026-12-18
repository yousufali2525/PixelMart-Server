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

const PROFILE_ALLOWED_FIELDS = [
  "name",
  "phone",
  "bio",
  "image",
  "storeName",
  "contactEmail",
  "website",
] as const;

export const updateProfile = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  const body =
    req.body && typeof req.body === "object" && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};

  const allowed: Record<string, unknown> = {};
  for (const field of PROFILE_ALLOWED_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      allowed[field] = body[field];
    }
  }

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

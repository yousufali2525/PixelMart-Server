import { ObjectId, Document, Filter } from "mongodb";
import { getDB } from "../../config/db";

interface UserDocument extends Document {
  _id: string | ObjectId;
  name?: string;
  email?: string;
  password?: string;
  photo?: string;
  image?: string;
  phone?: string;
  bio?: string;
  role?: string;
  status?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const usersCollection = () =>
  getDB().collection<UserDocument>("users");

const createServiceError = (message: string, statusCode: number) => {
  return Object.assign(new Error(message), { statusCode });
};

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface UpdateProfileInput {
  name?: string;
  photo?: string;
  image?: string;
  phone?: string;
  bio?: string;
}

export interface ListUsersQuery {
  page?: number;
  limit?: number;
  search?: string;
  role?: string;
  status?: string;
}

const findUserById = async (
  userId: string
): Promise<UserDocument | null> => {
  const collection = usersCollection();

  const found = await collection.findOne({ _id: userId });

  if (found) return found;

  if (ObjectId.isValid(userId)) {
    return collection.findOne({ _id: new ObjectId(userId) });
  }

  return null;
};

const sanitizeUser = (user: UserDocument) => {
  const { password, ...rest } = user;

  return {
    ...rest,
    id: rest._id?.toString(),
    photo: rest.photo || rest.image || null,
    image: rest.image || rest.photo || null,
    role: rest.role || "buyer",
    status: rest.status || "active",
  };
};

export const getCurrentUserService = async (userId: string) => {
  const user = await findUserById(userId);

  if (!user) {
    throw createServiceError("User not found", 404);
  }

  return sanitizeUser(user);
};

export const updateProfileService = async (
  userId: string,
  input: UpdateProfileInput
) => {
  const user = await findUserById(userId);

  if (!user) {
    throw createServiceError("User not found", 404);
  }

  const updateFields: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) updateFields.name = input.name;

  if (input.photo !== undefined) {
    updateFields.photo = input.photo;
    updateFields.image = input.photo;
  }

  if (input.image !== undefined) {
    updateFields.image = input.image;
    updateFields.photo = input.image;
  }

  if (input.phone !== undefined) updateFields.phone = input.phone;
  if (input.bio !== undefined) updateFields.bio = input.bio;

  const collection = usersCollection();

  await collection.updateOne(
    { _id: user._id },
    { $set: updateFields }
  );

  const updated = await findUserById(userId);

  return sanitizeUser(updated || user);
};

export const listUsersService = async (query: ListUsersQuery) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
  const skip = (page - 1) * limit;

  const filter: Filter<UserDocument> = {};

  if (query.role && ["admin", "seller", "buyer"].includes(query.role)) {
    filter.role = query.role;
  }

  if (query.status && ["active", "blocked"].includes(query.status)) {
    filter.status = query.status;
  }

  if (query.search?.trim()) {
    const regex = new RegExp(escapeRegex(query.search.trim()), "i");

    filter.$or = [
      { name: regex },
      { email: regex },
    ];
  }

  const collection = usersCollection();

  const [users, total] = await Promise.all([
    collection.find(filter).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
  ]);

  return {
    users: users.map(sanitizeUser),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const getUserDetailsService = async (userId: string) => {
  const user = await findUserById(userId);

  if (!user) {
    throw createServiceError("User not found", 404);
  }

  return sanitizeUser(user);
};

const ensureNotLastActiveAdmin = async (
  targetUser: UserDocument,
  newRole?: string,
  newStatus?: string
) => {
  const isTargetAdmin =
    targetUser.role === "admin" &&
    (targetUser.status === "active" || !targetUser.status);

  const isDemoting = newRole && newRole !== "admin";
  const isBlocking = newStatus === "blocked";

  if (isTargetAdmin && (isDemoting || isBlocking)) {
    const collection = usersCollection();

    const activeAdminsCount = await collection.countDocuments({
      role: "admin",
      $or: [
        { status: "active" },
        { status: { $exists: false } },
      ],
    });

    if (activeAdminsCount <= 1) {
      throw createServiceError(
        "Cannot demote or block the only active admin",
        400
      );
    }
  }
};

export const changeUserRoleService = async (
  adminUserId: string,
  targetUserId: string,
  role: "admin" | "seller" | "buyer"
) => {
  if (!["admin", "seller", "buyer"].includes(role)) {
    throw createServiceError("Invalid role", 400);
  }

  const targetUser = await findUserById(targetUserId);

  if (!targetUser) {
    throw createServiceError("Target user not found", 404);
  }

  if (String(targetUser._id) === adminUserId && role !== "admin") {
    throw createServiceError("You cannot change your own admin role", 400);
  }

  await ensureNotLastActiveAdmin(
    targetUser,
    role,
    targetUser.status
  );

  const collection = usersCollection();

  await collection.updateOne(
    { _id: targetUser._id },
    {
      $set: {
        role,
        updatedAt: new Date(),
      },
    }
  );

  const updated = await findUserById(targetUserId);

  return sanitizeUser(updated || targetUser);
};

export const setUsersStatusService = async (
  adminUserId: string,
  targetUserId: string,
  status: "active" | "blocked"
) => {
  if (!["active", "blocked"].includes(status)) {
    throw createServiceError("Invalid status", 400);
  }

  const targetUser = await findUserById(targetUserId);

  if (!targetUser) {
    throw createServiceError("Target user not found", 404);
  }

  if (String(targetUser._id) === adminUserId && status === "blocked") {
    throw createServiceError("You cannot block your own account", 400);
  }

  await ensureNotLastActiveAdmin(
    targetUser,
    targetUser.role,
    status
  );

  const collection = usersCollection();

  await collection.updateOne(
    { _id: targetUser._id },
    {
      $set: {
        status,
        updatedAt: new Date(),
      },
    }
  );

  const updated = await findUserById(targetUserId);

  return sanitizeUser(updated || targetUser);
};
import { Document, Filter, ObjectId, UpdateFilter } from "mongodb";
import { getDB } from "../../config/db";

type CouponType = "percentage" | "fixed";

const createServiceError = (message: string, statusCode: number) =>
  Object.assign(new Error(message), { statusCode });

const usersCollection = () => getDB().collection<Document>("users");

const isId = (value: string): boolean => /^[a-f0-9]{24}$/i.test(value);

const round2 = (value: number): number => Math.round(value * 100) / 100;

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const toNumber = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const findUserById = async (userId: string): Promise<Document | null> => {
  const users = usersCollection();
  const byString = await users.findOne({ _id: userId } as unknown as Filter<Document>);
  if (byString) return byString;
  if (isId(userId)) {
    return users.findOne({ _id: new ObjectId(userId) } as Filter<Document>);
  }
  return null;
};

const findAdminOwner = async (code: string): Promise<{ admin: Document; coupon: Document } | null> => {
  const admin = await usersCollection().findOne({
    role: "admin",
    "coupons.code": code,
  });
  if (!admin || !Array.isArray(admin.coupons)) return null;
  const coupon = (admin.coupons as Document[]).find((entry) => entry?.code === code);
  return coupon ? { admin, coupon } : null;
};

const sanitizeCoupon = (coupon: Document): Record<string, unknown> => ({
  code: coupon.code,
  type: coupon.type,
  value: Number(coupon.value),
  maxDiscount: coupon.maxDiscount ?? null,
  expiresAt: coupon.expiresAt,
  usageLimit: Number(coupon.usageLimit),
  usedCount: Number(coupon.usedCount ?? 0),
  active: Boolean(coupon.active),
  createdAt: coupon.createdAt ?? null,
  createdBy: coupon.createdBy ?? null,
  disabledAt: coupon.disabledAt ?? null,
  remainingUses: Math.max(0, Number(coupon.usageLimit) - Number(coupon.usedCount ?? 0)),
});

const normalizeCode = (value: unknown): string => {
  const code = text(value).toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) {
    throw createServiceError("Coupon code must be 3 to 30 letters, numbers, _ or -", 400);
  }
  return code;
};

const parseCouponInput = (input: Record<string, unknown>) => {
  const code = normalizeCode(input.code);
  const type = text(input.type).toLowerCase();
  if (type !== "percentage" && type !== "fixed") {
    throw createServiceError("Coupon type must be percentage or fixed", 400);
  }

  const value = toNumber(input.value);
  if (value === undefined || value <= 0) {
    throw createServiceError("Coupon value must be greater than 0", 400);
  }
  if (type === "percentage" && value > 100) {
    throw createServiceError("Percentage discount cannot exceed 100", 400);
  }

  const expiresAt = new Date(text(input.expiresAt));
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    throw createServiceError("Coupon expiry date must be in the future", 400);
  }

  const usageLimit = toNumber(input.usageLimit);
  if (usageLimit === undefined || !Number.isInteger(usageLimit) || usageLimit < 1) {
    throw createServiceError("Usage limit must be a positive whole number", 400);
  }

  const maxDiscount = toNumber(input.maxDiscount);
  if (maxDiscount !== undefined && maxDiscount <= 0) {
    throw createServiceError("Maximum discount must be greater than 0", 400);
  }

  return {
    code,
    type: type as CouponType,
    value,
    expiresAt,
    usageLimit,
    maxDiscount: maxDiscount ?? null,
  };
};

export const createCouponService = async (
  adminId: string,
  input: Record<string, unknown>
) => {
  const admin = await findUserById(adminId);
  if (!admin || admin.role !== "admin") {
    throw createServiceError("Admin not found", 404);
  }

  const data = parseCouponInput(input);
  const existing = await findAdminOwner(data.code);
  if (existing) {
    throw createServiceError("Coupon code already exists", 400);
  }

  const coupon: Document = {
    ...data,
    usedCount: 0,
    active: true,
    createdAt: new Date(),
    createdBy: adminId,
    disabledAt: null,
  };

  await usersCollection().updateOne(
    { _id: admin._id },
    {
      $push: { coupons: coupon },
      $set: { updatedAt: new Date() },
    } as unknown as UpdateFilter<Document>
  );

  return sanitizeCoupon(coupon);
};

export const listCouponsService = async (query: Record<string, unknown> = {}) => {
  const admins = await usersCollection()
    .find({ role: "admin", "coupons.0": { $exists: true } })
    .toArray();

  const coupons = admins.flatMap((admin) =>
    Array.isArray(admin.coupons) ? (admin.coupons as Document[]) : []
  );

  const status = text(query.status).toLowerCase();
  const now = Date.now();
  const filtered = coupons.filter((coupon) => {
    if (status === "active") {
      return Boolean(coupon.active) && new Date(coupon.expiresAt).getTime() > now;
    }
    if (status === "inactive") return !Boolean(coupon.active);
    if (status === "expired") return new Date(coupon.expiresAt).getTime() <= now;
    return true;
  });

  return {
    coupons: filtered.map(sanitizeCoupon),
    total: filtered.length,
  };
};

export const disableCouponService = async (
  adminId: string,
  code: string
) => {
  const admin = await findUserById(adminId);
  if (!admin || admin.role !== "admin") {
    throw createServiceError("Admin not found", 404);
  }

  const normalizedCode = normalizeCode(code);
  const owner = await findAdminOwner(normalizedCode);
  if (!owner) {
    throw createServiceError("Coupon not found", 404);
  }

  const disabledAt = new Date();
  await usersCollection().updateOne(
    { _id: owner.admin._id },
    {
      $set: {
        "coupons.$[coupon].active": false,
        "coupons.$[coupon].disabledAt": disabledAt,
        updatedAt: disabledAt,
      },
    },
    { arrayFilters: [{ "coupon.code": normalizedCode }] }
  );

  return sanitizeCoupon({ ...owner.coupon, active: false, disabledAt });
};

export const validateCouponForCheckout = async (
  code: string,
  buyerId: string
): Promise<Document> => {
  const normalizedCode = normalizeCode(code);
  const owner = await findAdminOwner(normalizedCode);
  if (!owner) {
    throw createServiceError("Coupon not found", 404);
  }

  if (!owner.coupon.active) {
    throw createServiceError("Coupon is disabled", 400);
  }
  if (new Date(owner.coupon.expiresAt).getTime() <= Date.now()) {
    throw createServiceError("Coupon has expired", 400);
  }

  const buyer = await findUserById(buyerId);
  if (!buyer) {
    throw createServiceError("User not found", 404);
  }
  if (Array.isArray(buyer.usedCoupons) && (buyer.usedCoupons as unknown[]).includes(normalizedCode)) {
    throw createServiceError("You have already used this coupon", 400);
  }
  if (Number(owner.coupon.usedCount ?? 0) >= Number(owner.coupon.usageLimit)) {
    throw createServiceError("Coupon usage limit has been reached", 400);
  }

  return owner.coupon;
};

export const claimCoupon = async (code: string, buyerId: string): Promise<void> => {
  const normalizedCode = normalizeCode(code);
  const owner = await findAdminOwner(normalizedCode);
  if (!owner) {
    throw createServiceError("Coupon not found", 404);
  }

  const limit = Number(owner.coupon.usageLimit);
  const claimed = await usersCollection().updateOne(
    { _id: owner.admin._id },
    { $inc: { "coupons.$[coupon].usedCount": 1 } },
    {
      arrayFilters: [
        {
          "coupon.code": normalizedCode,
          "coupon.active": true,
          "coupon.usedCount": { $lt: limit },
        },
      ],
    } as unknown as import("mongodb").UpdateOptions
  );
  if (claimed.matchedCount === 0 || claimed.modifiedCount === 0) {
    throw createServiceError("Coupon is no longer available", 400);
  }

  const buyer = await findUserById(buyerId);
  const added = await usersCollection().updateOne(
    { _id: buyer?._id ?? buyerId, usedCoupons: { $ne: normalizedCode } },
    { $addToSet: { usedCoupons: normalizedCode } }
  );
  if (added.matchedCount === 0) {
    await usersCollection().updateOne(
      { _id: owner.admin._id },
      { $inc: { "coupons.$[coupon].usedCount": -1 } },
      { arrayFilters: [{ "coupon.code": normalizedCode }] } as unknown as import("mongodb").UpdateOptions
    );
    throw createServiceError("You have already used this coupon", 400);
  }
};

export const releaseCoupon = async (code: string, buyerId: string): Promise<void> => {
  const normalizedCode = normalizeCode(code);
  const owner = await findAdminOwner(normalizedCode);
  if (owner) {
    await usersCollection().updateOne(
      { _id: owner.admin._id },
      { $inc: { "coupons.$[coupon].usedCount": -1 } },
      {
        arrayFilters: [
          { "coupon.code": normalizedCode, "coupon.usedCount": { $gt: 0 } },
        ],
      } as unknown as import("mongodb").UpdateOptions
    );
  }

  const buyer = await findUserById(buyerId);
  await usersCollection().updateOne(
    { _id: buyer?._id ?? buyerId },
    { $pull: { usedCoupons: { $eq: normalizedCode } } } as unknown as UpdateFilter<Document>
  );
};

export const calculateCouponDiscount = (coupon: Document, amount: number): number => {
  const value = Number(coupon.value);
  if (coupon.type === "percentage") {
    const raw = (amount * value) / 100;
    const cap = coupon.maxDiscount !== null && coupon.maxDiscount !== undefined
      ? Number(coupon.maxDiscount)
      : Number.POSITIVE_INFINITY;
    return round2(Math.min(raw, cap, amount));
  }
  return round2(Math.min(value, amount));
};

import { Document, Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db";

export type ApplicationStatus = "pending" | "approved" | "rejected";

const STATUSES: ApplicationStatus[] = ["pending", "approved", "rejected"];
const PAID_MATCH = { "payment.status": "paid" };

const createServiceError = (message: string, statusCode: number) =>
  Object.assign(new Error(message), { statusCode });

const applicationsCollection = () =>
  getDB().collection<Document>("sellerApplications");
const usersCollection = () => getDB().collection<Document>("users");
const ordersCollection = () => getDB().collection<Document>("orders");
const productsCollection = () => getDB().collection<Document>("products");

const isId = (value: string): boolean => /^[a-f0-9]{24}$/i.test(value);

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const round2 = (value: number): number => Math.round(value * 100) / 100;

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const toNumber = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const sanitize = (doc: Document): Record<string, unknown> => {
  const copy: Record<string, unknown> = { ...doc, id: String(doc._id) };
  delete copy._id;
  return copy;
};

const findUserById = async (id: string): Promise<Document | null> => {
  const users = usersCollection();
  const byString = await users.findOne({ _id: id } as unknown as Filter<Document>);
  if (byString) return byString;
  if (isId(id)) {
    return users.findOne({ _id: new ObjectId(id) } as Filter<Document>);
  }
  return null;
};

const loadApplication = async (id: string): Promise<Document> => {
  if (!isId(id)) {
    throw createServiceError("Invalid application ID", 400);
  }
  const application = await applicationsCollection().findOne({
    _id: new ObjectId(id),
  });
  if (!application) {
    throw createServiceError("Application not found", 404);
  }
  return application;
};

const parseApplicationInput = (input: Record<string, unknown>) => {
  const storeName = text(input.storeName);
  if (storeName.length < 3 || storeName.length > 60) {
    throw createServiceError("Store name must be 3 to 60 characters", 400);
  }

  const storeDescription = text(input.storeDescription);
  if (storeDescription.length < 20 || storeDescription.length > 1000) {
    throw createServiceError("Store description must be 20 to 1000 characters", 400);
  }

  const contactPhone = text(input.contactPhone);
  if (!/^\+?[\d\s-]{6,20}$/.test(contactPhone)) {
    throw createServiceError("A valid contact phone number is required", 400);
  }

  const portfolioUrl = text(input.portfolioUrl);
  if (portfolioUrl && !isHttpUrl(portfolioUrl)) {
    throw createServiceError("Portfolio URL must be a valid link", 400);
  }

  const experience = text(input.experience);
  if (experience.length > 500) {
    throw createServiceError("Experience must be at most 500 characters", 400);
  }

  const productTypes = text(input.productTypes);
  if (productTypes.length > 200) {
    throw createServiceError("Product types must be at most 200 characters", 400);
  }

  return {
    storeName,
    storeDescription,
    contactPhone,
    portfolioUrl,
    experience,
    productTypes,
  };
};

export const submitApplicationService = async (
  userId: string,
  input: Record<string, unknown>
) => {
  const user = await findUserById(userId);
  if (!user) {
    throw createServiceError("User not found", 404);
  }
  if (user.role !== "buyer") {
    throw createServiceError("Only buyers can apply to become a seller", 400);
  }

  const data = parseApplicationInput(input);
  const collection = applicationsCollection();
  const now = new Date();
  const existing = await collection.findOne({ userId });

  if (existing) {
    if (existing.status === "pending") {
      throw createServiceError("You already have a pending application", 400);
    }
    if (existing.status === "approved") {
      throw createServiceError("Your application is already approved", 400);
    }
    await collection.updateOne(
      { _id: existing._id },
      {
        $set: {
          ...data,
          status: "pending",
          rejectionReason: "",
          reviewedAt: null,
          reviewedBy: null,
          updatedAt: now,
        },
      }
    );
    const updated = await collection.findOne({ _id: existing._id });
    return sanitize(updated as Document);
  }

  const application: Document = {
    userId,
    userName: String(user.name ?? ""),
    userEmail: String(user.email ?? ""),
    ...data,
    status: "pending",
    rejectionReason: "",
    reviewedAt: null,
    reviewedBy: null,
    createdAt: now,
    updatedAt: now,
  };

  const result = await collection.insertOne(application);
  return sanitize({ ...application, _id: result.insertedId });
};

export const getMyApplicationService = async (userId: string) => {
  const application = await applicationsCollection().findOne({ userId });
  return application ? sanitize(application) : null;
};

export const listApplicationsService = async (query: Record<string, unknown>) => {
  const page = Math.max(1, Math.floor(toNumber(query.page) ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(toNumber(query.limit) ?? 10)));
  const skip = (page - 1) * limit;

  const filter: Filter<Document> = {};
  const status = text(query.status) as ApplicationStatus;
  if (STATUSES.includes(status)) filter.status = status;

  const search = text(query.search ?? query.q);
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ storeName: regex }, { userName: regex }, { userEmail: regex }];
  }

  const collection = applicationsCollection();
  const [items, total, counts] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
    collection.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
  ]);

  const statusCounts: Record<string, number> = {};
  for (const item of counts) {
    statusCounts[String(item._id)] = Number(item.count);
  }

  return {
    applications: items.map(sanitize),
    pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    statusCounts,
  };
};

export const getApplicationService = async (id: string) => {
  return sanitize(await loadApplication(id));
};

export const approveApplicationService = async (id: string, adminId: string) => {
  const application = await loadApplication(id);
  if (application.status === "approved") {
    throw createServiceError("Application is already approved", 400);
  }

  const user = await findUserById(String(application.userId));
  if (!user) {
    throw createServiceError("Applicant no longer exists", 404);
  }
  if (user.role === "admin") {
    throw createServiceError("Admin accounts cannot become sellers", 400);
  }

  const now = new Date();
  await usersCollection().updateOne(
    { _id: user._id },
    { $set: { role: "seller", storeName: application.storeName, updatedAt: now } }
  );

  await applicationsCollection().updateOne(
    { _id: application._id },
    {
      $set: {
        status: "approved",
        rejectionReason: "",
        reviewedAt: now,
        reviewedBy: adminId,
        updatedAt: now,
      },
    }
  );

  return getApplicationService(id);
};

export const rejectApplicationService = async (
  id: string,
  adminId: string,
  reason: unknown
) => {
  const rejectionReason = text(reason);
  if (rejectionReason.length < 5) {
    throw createServiceError("A rejection reason (at least 5 characters) is required", 400);
  }

  const application = await loadApplication(id);
  if (application.status === "approved") {
    throw createServiceError("Approved applications cannot be rejected", 400);
  }

  const now = new Date();
  await applicationsCollection().updateOne(
    { _id: application._id },
    {
      $set: {
        status: "rejected",
        rejectionReason,
        reviewedAt: now,
        reviewedBy: adminId,
        updatedAt: now,
      },
    }
  );

  return getApplicationService(id);
};

export const getPublicSellerProfileService = async (sellerId: string) => {
  const seller = await findUserById(sellerId);
  if (!seller || seller.role !== "seller") {
    throw createServiceError("Seller not found", 404);
  }

  const products = await productsCollection()
    .find(
      { sellerId, status: "approved" },
      { projection: { storageKey: 0, originalFileName: 0 } }
    )
    .sort({ createdAt: -1 })
    .toArray();

  const [stats] = await productsCollection()
    .aggregate([
      { $match: { sellerId, status: "approved" } },
      {
        $group: {
          _id: "$sellerId",
          totalSales: { $sum: "$totalSales" },
          averageRating: {
            $avg: { $cond: [{ $gt: ["$reviewCount", 0] }, "$rating", null] },
          },
        },
      },
    ])
    .toArray();

  return {
    seller: {
      id: String(seller._id),
      name: String(seller.name ?? ""),
      image: String(seller.image ?? seller.photo ?? seller.photoURL ?? ""),
      bio: String(seller.bio ?? ""),
      storeName: String(seller.storeName ?? ""),
      joinedAt: seller.createdAt ?? null,
    },
    stats: {
      productCount: products.length,
      totalSales: Number(stats?.totalSales ?? 0),
      averageRating: stats?.averageRating ? round2(Number(stats.averageRating)) : 0,
    },
    products: products.map((product) => {
      const copy: Record<string, unknown> = { ...product, id: String(product._id) };
      delete copy._id;
      if (copy.categoryId) copy.categoryId = String(copy.categoryId);
      return copy;
    }),
  };
};

export const listSellerSalesService = async (
  sellerId: string,
  query: Record<string, unknown>
) => {
  const page = Math.max(1, Math.floor(toNumber(query.page) ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(toNumber(query.limit) ?? 10)));

  const [result] = await ordersCollection()
    .aggregate([
      { $match: PAID_MATCH },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      { $sort: { createdAt: -1 } },
      {
        $facet: {
          items: [
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $project: {
                _id: 0,
                orderId: 1,
                purchasedAt: "$createdAt",
                productId: { $toString: "$items.productId" },
                productName: "$items.name",
                quantity: "$items.quantity",
                grossSale: "$items.finalPrice",
                commission: "$items.commission",
                netEarning: "$items.sellerEarning",
              },
            },
          ],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray();

  const total: number = result?.total?.[0]?.count ?? 0;

  return {
    sales: result?.items ?? [],
    pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
};

export const getSellerEarningsService = async (sellerId: string) => {
  const orders = ordersCollection();

  const [totals] = await orders
    .aggregate([
      { $match: PAID_MATCH },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      {
        $group: {
          _id: null,
          grossSales: { $sum: "$items.finalPrice" },
          commission: { $sum: "$items.commission" },
          netEarnings: { $sum: "$items.sellerEarning" },
          itemsSold: { $sum: "$items.quantity" },
        },
      },
    ])
    .toArray();

  const history = await orders
    .aggregate([
      { $match: PAID_MATCH },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      {
        $group: {
          _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } },
          grossSales: { $sum: "$items.finalPrice" },
          commission: { $sum: "$items.commission" },
          netEarnings: { $sum: "$items.sellerEarning" },
          itemsSold: { $sum: "$items.quantity" },
        },
      },
      { $sort: { "_id.year": -1, "_id.month": -1 } },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          month: "$_id.month",
          grossSales: 1,
          commission: 1,
          netEarnings: 1,
          itemsSold: 1,
        },
      },
    ])
    .toArray();

  return {
    grossSales: round2(Number(totals?.grossSales ?? 0)),
    commission: round2(Number(totals?.commission ?? 0)),
    netEarnings: round2(Number(totals?.netEarnings ?? 0)),
    itemsSold: Number(totals?.itemsSold ?? 0),
    commissionRate: 0.1,
    history,
  };
};
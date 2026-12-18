import { Document, Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db";

type ReviewStatus = "active" | "removed";

const createServiceError = (message: string, statusCode: number) =>
  Object.assign(new Error(message), { statusCode });

const reviewsCollection = () => getDB().collection<Document>("reviews");
const productsCollection = () => getDB().collection<Document>("products");
const ordersCollection = () => getDB().collection<Document>("orders");
const usersCollection = () => getDB().collection<Document>("users");

const isId = (value: string): boolean => /^[a-f0-9]{24}$/i.test(value);

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toNumber = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const getPaging = (query: Record<string, unknown>, defaultLimit = 10) => {
  const page = Math.max(1, Math.floor(toNumber(query.page) ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(toNumber(query.limit) ?? defaultLimit)));
  return { page, limit, skip: (page - 1) * limit };
};

const buildPagination = (total: number, page: number, limit: number) => ({
  total,
  page,
  limit,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

const sanitizeReview = (
  review: Document,
  options: { includePrivate?: boolean } = {}
): Record<string, unknown> => {
  const copy: Record<string, unknown> = {
    ...review,
    id: String(review._id),
    productId: String(review.productId),
  };
  delete copy._id;
  if (!options.includePrivate) {
    delete copy.buyerId;
    delete copy.removedBy;
    delete copy.removalReason;
  }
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

const loadReview = async (id: string): Promise<Document> => {
  if (!isId(id)) {
    throw createServiceError("Invalid review ID", 400);
  }
  const review = await reviewsCollection().findOne({ _id: new ObjectId(id) });
  if (!review) {
    throw createServiceError("Review not found", 404);
  }
  return review;
};

const recalculateProductRating = async (productId: ObjectId): Promise<void> => {
  const [stats] = await reviewsCollection()
    .aggregate([
      { $match: { productId, status: "active" } },
      { $group: { _id: "$productId", average: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray();

  await productsCollection().updateOne(
    { _id: productId },
    {
      $set: {
        rating: stats ? Math.round(Number(stats.average) * 10) / 10 : 0,
        reviewCount: stats ? Number(stats.count) : 0,
      },
    }
  );
};

const parseReviewInput = (input: Record<string, unknown>, partial: boolean) => {
  const out: { rating?: number; comment?: string } = {};

  if (!partial || input.rating !== undefined) {
    const rating = toNumber(input.rating);
    if (rating === undefined || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw createServiceError("Rating must be a whole number from 1 to 5", 400);
    }
    out.rating = rating;
  }

  if (!partial || input.comment !== undefined) {
    const comment = text(input.comment);
    if (comment.length < 5 || comment.length > 1000) {
      throw createServiceError("Comment must be 5 to 1000 characters", 400);
    }
    out.comment = comment;
  }

  return out;
};

export const listProductReviewsService = async (
  productId: string,
  query: Record<string, unknown>
) => {
  if (!isId(productId)) {
    throw createServiceError("Invalid product ID", 400);
  }

  const objectId = new ObjectId(productId);
  const { page, limit, skip } = getPaging(query);
  const filter: Filter<Document> = { productId: objectId, status: "active" };
  const collection = reviewsCollection();

  const [items, total, breakdown] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
    collection
      .aggregate([
        { $match: filter },
        { $group: { _id: "$rating", count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const ratingBreakdown: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
  for (const item of breakdown) {
    ratingBreakdown[String(item._id)] = Number(item.count);
  }

  return {
    reviews: items.map((item) => sanitizeReview(item)),
    pagination: buildPagination(total, page, limit),
    ratingBreakdown,
  };
};

export const listLatestReviewsService = async (limit = 6) => {
  const items = await reviewsCollection()
    .find({ status: "active" })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
  return items.map((item) => sanitizeReview(item));
};

export const createReviewService = async (
  buyerId: string,
  productId: string,
  input: Record<string, unknown>
) => {
  if (!isId(productId)) {
    throw createServiceError("Invalid product ID", 400);
  }

  const objectId = new ObjectId(productId);
  const product = await productsCollection().findOne({ _id: objectId });
  if (!product) {
    throw createServiceError("Product not found", 404);
  }
  if (product.sellerId === buyerId) {
    throw createServiceError("You cannot review your own product", 400);
  }

  const purchased = await ordersCollection().findOne({
    buyerId,
    "payment.status": "paid",
    "items.productId": objectId,
  });
  if (!purchased) {
    throw createServiceError("Only buyers who purchased this product can review it", 403);
  }

  const existing = await reviewsCollection().findOne({ productId: objectId, buyerId });
  if (existing) {
    throw createServiceError(
      existing.status === "removed"
        ? "Your review for this product was removed by an admin"
        : "You have already reviewed this product",
      400
    );
  }

  const data = parseReviewInput(input, false);
  const buyer = await findUserById(buyerId);
  const now = new Date();

  const review: Document = {
    productId: objectId,
    productName: String(product.name ?? ""),
    buyerId,
    buyerName: String(buyer?.name ?? "Anonymous"),
    buyerImage: String(buyer?.image ?? buyer?.photo ?? buyer?.photoURL ?? ""),
    rating: data.rating,
    comment: data.comment,
    status: "active" as ReviewStatus,
    removalReason: "",
    removedBy: null,
    createdAt: now,
    updatedAt: now,
  };

  const result = await reviewsCollection().insertOne(review);
  await recalculateProductRating(objectId);

  return sanitizeReview({ ...review, _id: result.insertedId }, { includePrivate: true });
};

export const updateReviewService = async (
  buyerId: string,
  id: string,
  input: Record<string, unknown>
) => {
  const review = await loadReview(id);
  if (review.buyerId !== buyerId) {
    throw createServiceError("You can only edit your own reviews", 403);
  }
  if (review.status !== "active") {
    throw createServiceError("This review can no longer be edited", 400);
  }

  const data = parseReviewInput(input, true);
  if (data.rating === undefined && data.comment === undefined) {
    throw createServiceError("Provide a rating or comment to update", 400);
  }

  await reviewsCollection().updateOne(
    { _id: review._id },
    { $set: { ...data, updatedAt: new Date() } }
  );
  await recalculateProductRating(review.productId as ObjectId);

  return sanitizeReview(await loadReview(id), { includePrivate: true });
};

export const deleteReviewService = async (buyerId: string, id: string) => {
  const review = await loadReview(id);
  if (review.buyerId !== buyerId) {
    throw createServiceError("You can only delete your own reviews", 403);
  }

  await reviewsCollection().deleteOne({ _id: review._id });
  await recalculateProductRating(review.productId as ObjectId);

  return { message: "Review deleted successfully" };
};

export const listMyReviewsService = async (
  buyerId: string,
  query: Record<string, unknown>
) => {
  const { page, limit, skip } = getPaging(query);
  const filter: Filter<Document> = { buyerId };
  const collection = reviewsCollection();

  const [items, total] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
  ]);

  return {
    reviews: items.map((item) => sanitizeReview(item, { includePrivate: true })),
    pagination: buildPagination(total, page, limit),
  };
};

export const listSellerReviewsService = async (
  sellerId: string,
  query: Record<string, unknown>
) => {
  const { page, limit, skip } = getPaging(query);

  const productFilter: Filter<Document> = { sellerId };
  const productId = text(query.productId);
  if (productId && isId(productId)) {
    productFilter._id = new ObjectId(productId);
  }

  const products = await productsCollection()
    .find(productFilter, { projection: { _id: 1 } })
    .toArray();
  const productIds = products.map((product) => product._id);

  const filter: Filter<Document> = {
    productId: { $in: productIds },
    status: "active",
  };

  const rating = toNumber(query.rating);
  if (rating !== undefined && Number.isInteger(rating) && rating >= 1 && rating <= 5) {
    filter.rating = rating;
  }

  const collection = reviewsCollection();
  const [items, total] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
  ]);

  return {
    reviews: items.map((item) => sanitizeReview(item)),
    pagination: buildPagination(total, page, limit),
  };
};

export const listAdminReviewsService = async (query: Record<string, unknown>) => {
  const { page, limit, skip } = getPaging(query);
  const collection = reviewsCollection();

  const match: Document = {};

  const status = text(query.status);
  if (status === "active" || status === "removed") match.status = status;

  const productId = text(query.productId);
  if (productId && isId(productId)) {
    const objectId = new ObjectId(productId);
    match.$or = [{ productId: objectId }, { productId }];
  }

  const rating = toNumber(query.rating);
  if (rating !== undefined && Number.isInteger(rating) && rating >= 1 && rating <= 5) {
    match.rating = rating;
  }

  const search = text(query.search ?? query.q);
  const regex = search ? new RegExp(escapeRegex(search), "i") : null;

  const basePipeline: Document[] = [
    { $match: match },
    {
      $lookup: {
        from: "users",
        let: { buyerId: "$buyerId" },
        pipeline: [
          {
            $match: {
              $expr: {
                $or: [
                  { $eq: ["$_id", "$$buyerId"] },
                  { $eq: [{ $toString: "$_id" }, { $toString: "$$buyerId" }] },
                ],
              },
            },
          },
          { $project: { name: 1 } },
        ],
        as: "reviewer",
      },
    },
    {
      $lookup: {
        from: "products",
        let: { productId: "$productId" },
        pipeline: [
          {
            $match: {
              $expr: {
                $or: [
                  { $eq: ["$_id", "$$productId"] },
                  { $eq: [{ $toString: "$_id" }, { $toString: "$$productId" }] },
                ],
              },
            },
          },
          { $project: { name: 1 } },
        ],
        as: "product",
      },
    },
    {
      $addFields: {
        reviewerName: {
          $ifNull: [
            { $arrayElemAt: ["$reviewer.name", 0] },
            { $ifNull: ["$buyerName", "Anonymous"] },
          ],
        },
        productName: {
          $ifNull: [
            { $arrayElemAt: ["$product.name", 0] },
            { $ifNull: ["$productName", "Deleted product"] },
          ],
        },
      },
    },
    ...(regex
      ? [
          {
            $match: {
              $or: [
                { reviewerName: regex },
                { productName: regex },
                { comment: regex },
              ],
            },
          },
        ]
      : []),
  ];

  const [items, totalResult, counts] = await Promise.all([
    collection
      .aggregate([
        ...basePipeline,
        { $sort: { createdAt: -1, _id: -1 } },
        { $skip: skip },
        { $limit: limit },
        {
          $project: {
            id: { $toString: "$_id" },
            productId: { $toString: "$productId" },
            buyerId: 1,
            reviewerName: 1,
            buyerName: 1,
            productName: 1,
            rating: 1,
            comment: 1,
            createdAt: 1,
            updatedAt: 1,
            status: { $ifNull: ["$status", "active"] },
            removalReason: { $ifNull: ["$removalReason", ""] },
            removedBy: { $ifNull: ["$removedBy", null] },
          },
        },
      ])
      .toArray(),
    collection.aggregate([...basePipeline, { $count: "total" }]).toArray(),
    collection.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
  ]);

  const total = Number(totalResult[0]?.total ?? 0);
  const statusCounts: Record<string, number> = {};
  for (const item of counts) {
    statusCounts[String(item._id)] = Number(item.count);
  }

  return {
    reviews: items,
    pagination: buildPagination(total, page, limit),
    statusCounts,
  };
};

export const removeReviewByAdminService = async (
  id: string,
  adminId: string,
  reason: unknown
) => {
  const removalReason = text(reason);
  if (!removalReason) {
    throw createServiceError("A moderation reason is required", 400);
  }
  if (removalReason.length > 500) {
    throw createServiceError("Moderation reason must be at most 500 characters", 400);
  }

  const review = await loadReview(id);
  if (review.status === "removed") {
    throw createServiceError("Review is already removed", 400);
  }

  await reviewsCollection().updateOne(
    { _id: review._id },
    {
      $set: {
        status: "removed" as ReviewStatus,
        removalReason,
        removedBy: adminId,
        updatedAt: new Date(),
      },
    }
  );
  await recalculateProductRating(review.productId as ObjectId);

  return sanitizeReview(await loadReview(id), { includePrivate: true });
};
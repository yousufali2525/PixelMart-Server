import { Document, Filter, ObjectId, WithId } from "mongodb";
import { getDB } from "../../config/db";
import { removeStoredFile } from "./upload";

export type ProductStatus = "pending" | "approved" | "rejected" | "archived";

export interface ProductDocument {
  _id?: ObjectId;
  name: string;
  categoryId: ObjectId;
  categoryName: string;
  shortDescription: string;
  description: string;
  thumbnail: string;
  previewImages: string[];
  storageKey: string;
  originalFileName: string;
  fileType: string;
  fileSize: number;
  price: number;
  discountPrice: number | null;
  tags: string[];
  sellerId: string;
  sellerName: string;
  sellerImage: string;
  status: ProductStatus;
  rejectionReason: string;
  totalSales: number;
  rating: number;
  reviewCount: number;
  createdAt: Date;
  updatedAt: Date;
}

type ProductFields = Partial<
  Pick<
    ProductDocument,
    | "name"
    | "shortDescription"
    | "description"
    | "thumbnail"
    | "previewImages"
    | "price"
    | "discountPrice"
    | "tags"
    | "fileType"
  >
> & { categoryId?: string };

interface Paging {
  page: number;
  limit: number;
  skip: number;
}

type SortSpec = Record<string, 1 | -1>;

const STATUSES: ProductStatus[] = ["pending", "approved", "rejected", "archived"];
const PUBLIC_PROJECTION = { storageKey: 0, originalFileName: 0 };

const createServiceError = (message: string, statusCode: number) =>
  Object.assign(new Error(message), { statusCode });

const productsCollection = () => getDB().collection<ProductDocument>("products");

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

const parseList = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value !== "string" || !value.trim()) return [];
  const raw = value.trim();
  if (raw.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
};

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const getPaging = (query: Record<string, unknown>, defaultLimit = 4): Paging => {
  const page = Math.max(1, Math.floor(toNumber(query.page) ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(toNumber(query.limit) ?? defaultLimit)));
  return { page, limit, skip: (page - 1) * limit };
};

const buildPagination = (total: number, paging: Paging) => ({
  total,
  page: paging.page,
  limit: paging.limit,
  totalPages: Math.max(1, Math.ceil(total / paging.limit)),
});

export const sanitizeProduct = (product: Document): Record<string, unknown> => {
  const copy: Record<string, unknown> = { ...product, id: String(product._id) };
  delete copy._id;
  delete copy.storageKey;
  delete copy.originalFileName;
  if (copy.categoryId) copy.categoryId = String(copy.categoryId);
  return copy;
};

const findUserById = async (id: string): Promise<Document | null> => {
  const users = getDB().collection<Document>("users");
  const byString = await users.findOne({ _id: id } as unknown as Filter<Document>);
  if (byString) return byString;
  if (isId(id)) {
    return users.findOne({ _id: new ObjectId(id) } as Filter<Document>);
  }
  return null;
};

const resolveCategory = async (categoryId: string) => {
  const category = await getDB()
    .collection<Document>("categories")
    .findOne({ _id: new ObjectId(categoryId) } as Filter<Document>);
  if (
    !category ||
    category.active === false ||
    category.isActive === false ||
    category.status === "inactive"
  ) {
    throw createServiceError("Category not found or inactive", 400);
  }
  return {
    id: new ObjectId(categoryId),
    name: String(category.name ?? category.title ?? ""),
  };
};

const parseProductInput = (
  input: Record<string, unknown>,
  partial: boolean
): ProductFields => {
  const out: ProductFields = {};
  const has = (key: string): boolean => input[key] !== undefined;
  const wants = (key: string): boolean => {
    if (!partial && !has(key)) {
      throw createServiceError(`${key} is required`, 400);
    }
    return has(key);
  };

  if (wants("name")) {
    const value = text(input.name);
    if (value.length < 3 || value.length > 120) {
      throw createServiceError("Product name must be 3 to 120 characters", 400);
    }
    out.name = value;
  }

  if (wants("shortDescription")) {
    const value = text(input.shortDescription);
    if (value.length < 10 || value.length > 300) {
      throw createServiceError("Short description must be 10 to 300 characters", 400);
    }
    out.shortDescription = value;
  }

  if (wants("description")) {
    const value = text(input.description);
    if (value.length < 20) {
      throw createServiceError("Full description must be at least 20 characters", 400);
    }
    out.description = value;
  }

  if (wants("thumbnail")) {
    const value = text(input.thumbnail);
    if (!isHttpUrl(value)) {
      throw createServiceError("Thumbnail must be a valid image URL", 400);
    }
    out.thumbnail = value;
  }

  if (wants("previewImages")) {
    const list = parseList(input.previewImages);
    if (list.length === 0 || list.length > 8 || !list.every(isHttpUrl)) {
      throw createServiceError("Provide 1 to 8 valid preview image URLs", 400);
    }
    out.previewImages = list;
  }

  if (wants("price")) {
    const value = toNumber(input.price);
    if (value === undefined || value <= 0) {
      throw createServiceError("Price must be greater than 0", 400);
    }
    out.price = value;
  }

  if (has("discountPrice")) {
    const raw = input.discountPrice;
    if (raw === "" || raw === null) {
      out.discountPrice = null;
    } else {
      const value = toNumber(raw);
      if (value === undefined || value <= 0) {
        throw createServiceError("Discount price must be greater than 0", 400);
      }
      out.discountPrice = value;
    }
  }

  if (wants("tags")) {
    const list = Array.from(new Set(parseList(input.tags).map((tag) => tag.toLowerCase())));
    if (list.length === 0 || list.length > 10) {
      throw createServiceError("Provide 1 to 10 tags", 400);
    }
    out.tags = list;
  }

  if (wants("fileType")) {
    const value = text(input.fileType).toLowerCase();
    if (!value || value.length > 20) {
      throw createServiceError("File type is required", 400);
    }
    out.fileType = value;
  }

  if (wants("categoryId")) {
    const value = text(input.categoryId);
    if (!isId(value)) {
      throw createServiceError("Invalid category ID", 400);
    }
    out.categoryId = value;
  }

  return out;
};

const assertDiscount = (price: number, discountPrice: number | null | undefined) => {
  if (discountPrice !== null && discountPrice !== undefined && discountPrice >= price) {
    throw createServiceError("Discount price must be lower than the regular price", 400);
  }
};

const findPaginated = async (
  filter: Filter<ProductDocument>,
  sort: SortSpec,
  paging: Paging
) => {
  const collection = productsCollection();
  const [items, total] = await Promise.all([
    collection
      .find(filter, { projection: PUBLIC_PROJECTION })
      .sort(sort)
      .skip(paging.skip)
      .limit(paging.limit)
      .toArray(),
    collection.countDocuments(filter),
  ]);
  return {
    products: items.map(sanitizeProduct),
    pagination: buildPagination(total, paging),
  };
};

const listApproved = async (sort: SortSpec, limit: number) => {
  const items = await productsCollection()
    .find({ status: "approved" }, { projection: PUBLIC_PROJECTION })
    .sort(sort)
    .limit(limit)
    .toArray();
  return items.map(sanitizeProduct);
};

const loadProduct = async (id: string): Promise<WithId<ProductDocument>> => {
  if (!isId(id)) {
    throw createServiceError("Invalid product ID", 400);
  }
  const product = await productsCollection().findOne({ _id: new ObjectId(id) });
  if (!product) {
    throw createServiceError("Product not found", 404);
  }
  return product;
};

const findSanitized = async (id: ObjectId) => {
  const product = await productsCollection().findOne(
    { _id: id },
    { projection: PUBLIC_PROJECTION }
  );
  if (!product) {
    throw createServiceError("Product not found", 404);
  }
  return sanitizeProduct(product);
};

export const listPublicProductsService = async (query: Record<string, unknown>) => {
  const paging = getPaging(query);
  const match: Document = { status: "approved" };

  const search = text(query.search ?? query.q);
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    match.$or = [
      { name: regex },
      { description: regex },
      { shortDescription: regex },
      { tags: regex },
      {
        $expr: {
          $regexMatch: {
            input: {
              $reduce: {
                input: { $cond: [{ $isArray: "$tags" }, "$tags", []] },
                initialValue: "",
                in: {
                  $concat: [
                    "$$value",
                    { $toString: { $ifNull: ["$$this", ""] } },
                  ],
                },
              },
            },
            regex: escapeRegex(search),
            options: "i",
          },
        },
      },
      { sellerName: regex },
      { categoryName: regex },
    ];
  }

  const category = text(query.category);
  if (category && category.toLowerCase() !== "all") {
    if (isId(category)) {
      match.categoryId = new ObjectId(category);
    } else {
      match.categoryName = new RegExp(`^${escapeRegex(category)}$`, "i");
    }
  }

  const fileType = text(query.fileType);
  if (fileType && fileType.toLowerCase() !== "all") {
    match.fileType = new RegExp(`^${escapeRegex(fileType)}$`, "i");
  }

  const minRating = toNumber(query.minRating ?? query.rating);
  if (minRating !== undefined && minRating > 0) {
    match.rating = { $gte: minRating };
  }

  const pipeline: Document[] = [
    { $match: match },
    { $addFields: { finalPrice: { $ifNull: ["$discountPrice", "$price"] } } },
  ];

  const priceRange: Document = {};
  const minPrice = toNumber(query.minPrice);
  const maxPrice = toNumber(query.maxPrice);
  if (minPrice !== undefined) priceRange.$gte = minPrice;
  if (maxPrice !== undefined) priceRange.$lte = maxPrice;
  if (Object.keys(priceRange).length > 0) {
    pipeline.push({ $match: { finalPrice: priceRange } });
  }

  const sortKey = text(query.sort);
  let sort: SortSpec = { createdAt: -1, _id: -1 };
  if (sortKey === "price_asc") sort = { finalPrice: 1, _id: 1 };
  if (sortKey === "price_desc") sort = { finalPrice: -1, _id: -1 };
  if (sortKey === "popular" || sortKey === "best_selling") {
    sort = { totalSales: -1, rating: -1, _id: -1 };
  }

  pipeline.push(
    { $sort: sort },
    {
      $facet: {
        items: [
          { $skip: paging.skip },
          { $limit: paging.limit },
          { $project: PUBLIC_PROJECTION },
        ],
        total: [{ $count: "count" }],
      },
    }
  );

  const [result] = await productsCollection().aggregate(pipeline).toArray();
  const items: Document[] = result?.items ?? [];
  const total: number = result?.total?.[0]?.count ?? 0;

  return {
    products: items.map(sanitizeProduct),
    pagination: buildPagination(total, paging),
  };
};

export const getFeaturedProductsService = () =>
  listApproved({ rating: -1, totalSales: -1, createdAt: -1 }, 6);

export const getTrendingProductsService = () =>
  listApproved({ totalSales: -1, rating: -1, createdAt: -1 }, 8);

export const getRecentProductsService = () => listApproved({ createdAt: -1 }, 8);

export const getFeaturedCreatorsService = async (limit = 6) => {
  return productsCollection()
    .aggregate([
      { $match: { status: "approved" } },
      {
        $group: {
          _id: "$sellerId",
          name: { $first: "$sellerName" },
          image: { $first: "$sellerImage" },
          productCount: { $sum: 1 },
          totalSales: { $sum: "$totalSales" },
        },
      },
      { $sort: { productCount: -1, totalSales: -1 } },
      { $limit: limit },
      {
        $project: {
          _id: 0,
          sellerId: "$_id",
          name: 1,
          image: 1,
          productCount: 1,
          totalSales: 1,
        },
      },
    ])
    .toArray();
};

export const getPublicProductService = async (id: string) => {
  const product = await loadProduct(id);
  if (product.status !== "approved") {
    throw createServiceError("Product not found", 404);
  }
  return findSanitized(product._id);
};

export const compareProductsService = async (input: unknown) => {
  const submitted = Array.isArray(input) ? input : [];
  if (submitted.length === 0) {
    throw createServiceError("Provide at least one product ID", 400);
  }
  if (submitted.length > 3) {
    throw createServiceError("You can compare up to 3 products at a time", 400);
  }

  const ids = Array.from(
    new Set(
      submitted
        .map((value) => text(value))
        .filter((value) => isId(value))
    )
  );

  if (ids.length === 0) {
    throw createServiceError("Provide at least one valid product ID", 400);
  }

  const products = await productsCollection()
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, status: "approved" })
    .toArray();

  if (products.length === 0) {
    throw createServiceError("No approved products were found", 404);
  }

  const byId = new Map(products.map((product) => [String(product._id), product]));

  return {
    products: ids.flatMap((id) => {
      const product = byId.get(id);
      return product ? [sanitizeProduct(product)] : [];
    }),
  };
};

export const createProductService = async (
  sellerId: string,
  input: Record<string, unknown>,
  file?: Express.Multer.File
) => {
  if (!file) {
    throw createServiceError("Product file is required", 400);
  }

  const fields = parseProductInput(input, false);
  assertDiscount(fields.price as number, fields.discountPrice);

  const category = await resolveCategory(fields.categoryId as string);
  const seller = await findUserById(sellerId);
  const now = new Date();

  const product: ProductDocument = {
    name: fields.name as string,
    categoryId: category.id,
    categoryName: category.name,
    shortDescription: fields.shortDescription as string,
    description: fields.description as string,
    thumbnail: fields.thumbnail as string,
    previewImages: fields.previewImages as string[],
    storageKey: file.filename,
    originalFileName: file.originalname,
    fileType: fields.fileType as string,
    fileSize: file.size,
    price: fields.price as number,
    discountPrice: fields.discountPrice ?? null,
    tags: fields.tags as string[],
    sellerId,
    sellerName: String(seller?.name ?? ""),
    sellerImage: String(seller?.image ?? seller?.photo ?? seller?.photoURL ?? ""),
    status: "pending",
    rejectionReason: "",
    totalSales: 0,
    rating: 0,
    reviewCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const result = await productsCollection().insertOne(product);
  return findSanitized(result.insertedId);
};

export const listSellerProductsService = async (
  sellerId: string,
  query: Record<string, unknown>
) => {
  const filter: Filter<ProductDocument> = { sellerId };
  const status = text(query.status) as ProductStatus;
  if (STATUSES.includes(status)) filter.status = status;
  const search = text(query.search ?? query.q);
  if (search) filter.name = new RegExp(escapeRegex(search), "i");
  return findPaginated(filter, { createdAt: -1 }, getPaging(query, 10));
};

export const getSellerProductService = async (id: string, sellerId: string) => {
  const product = await loadProduct(id);
  if (product.sellerId !== sellerId) {
    throw createServiceError("You can only access your own products", 403);
  }
  return findSanitized(product._id);
};

const IMPORTANT_FIELDS: (keyof ProductFields)[] = [
  "name",
  "shortDescription",
  "description",
  "thumbnail",
  "previewImages",
  "price",
  "discountPrice",
  "categoryId",
];

export const updateSellerProductService = async (
  id: string,
  sellerId: string,
  input: Record<string, unknown>,
  file?: Express.Multer.File
) => {
  const product = await loadProduct(id);
  if (product.sellerId !== sellerId) {
    throw createServiceError("You can only update your own products", 403);
  }
  if (product.status === "archived") {
    throw createServiceError("Archived products cannot be edited", 400);
  }

  const fields = parseProductInput(input, true);
  const price = fields.price ?? product.price;
  const discountPrice =
    fields.discountPrice !== undefined ? fields.discountPrice : product.discountPrice;
  assertDiscount(price, discountPrice);

  const updates: Partial<ProductDocument> = { updatedAt: new Date() };
  const { categoryId, ...rest } = fields;
  Object.assign(updates, rest);

  if (categoryId !== undefined) {
    const category = await resolveCategory(categoryId);
    updates.categoryId = category.id;
    updates.categoryName = category.name;
  }

  if (file) {
    updates.storageKey = file.filename;
    updates.originalFileName = file.originalname;
    updates.fileSize = file.size;
  }

  const importantChanged = IMPORTANT_FIELDS.some((key) => {
    const next = fields[key];
    if (next === undefined) return false;
    const previous = key === "categoryId" ? String(product.categoryId) : product[key];
    return JSON.stringify(next) !== JSON.stringify(previous);
  });

  if (file || importantChanged) {
    updates.status = "pending";
    updates.rejectionReason = "";
  }

  await productsCollection().updateOne({ _id: product._id }, { $set: updates });

  if (file) {
    await removeStoredFile(product.storageKey);
  }

  return findSanitized(product._id);
};

export const archiveSellerProductService = async (id: string, sellerId: string) => {
  const product = await loadProduct(id);
  if (product.sellerId !== sellerId) {
    throw createServiceError("You can only archive your own products", 403);
  }
  await productsCollection().updateOne(
    { _id: product._id },
    { $set: { status: "archived", updatedAt: new Date() } }
  );
  return { message: "Product archived successfully" };
};

export const listAdminProductsService = async (query: Record<string, unknown>) => {
  const filter: Filter<ProductDocument> = {};
  const status = text(query.status) as ProductStatus;
  if (STATUSES.includes(status)) filter.status = status;

  const category = text(query.category);
  if (category && isId(category)) filter.categoryId = new ObjectId(category);

  const search = text(query.search ?? query.q);
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: regex }, { sellerName: regex }];
  }

  const result = await findPaginated(filter, { createdAt: -1 }, getPaging(query, 10));

  const counts = await productsCollection()
    .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }])
    .toArray();
  const statusCounts: Record<string, number> = {};
  for (const item of counts) {
    statusCounts[String(item._id)] = Number(item.count);
  }

  return { ...result, statusCounts };
};

export const getAdminProductService = async (id: string) => {
  const product = await loadProduct(id);
  return findSanitized(product._id);
};

export const approveProductService = async (id: string) => {
  const product = await loadProduct(id);
  if (product.status === "archived") {
    throw createServiceError("Archived products cannot be approved", 400);
  }
  if (product.status === "approved") {
    throw createServiceError("Product is already approved", 400);
  }
  await productsCollection().updateOne(
    { _id: product._id },
    { $set: { status: "approved", rejectionReason: "", updatedAt: new Date() } }
  );
  return findSanitized(product._id);
};

export const rejectProductService = async (id: string, reason: unknown) => {
  const rejectionReason = text(reason);
  if (rejectionReason.length < 5) {
    throw createServiceError("A rejection reason (at least 5 characters) is required", 400);
  }
  const product = await loadProduct(id);
  if (product.status === "archived") {
    throw createServiceError("Archived products cannot be rejected", 400);
  }
  await productsCollection().updateOne(
    { _id: product._id },
    { $set: { status: "rejected", rejectionReason, updatedAt: new Date() } }
  );
  return findSanitized(product._id);
};

export const archiveProductByAdminService = async (id: string) => {
  const product = await loadProduct(id);
  await productsCollection().updateOne(
    { _id: product._id },
    { $set: { status: "archived", updatedAt: new Date() } }
  );
  return findSanitized(product._id);
};

export const deleteProductByAdminService = async (id: string) => {
  const product = await loadProduct(id);
  await productsCollection().deleteOne({ _id: product._id });
  await removeStoredFile(product.storageKey);
  return { message: "Product deleted successfully" };
};
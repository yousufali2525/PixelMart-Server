
import { ObjectId, Document, Filter } from "mongodb";
import { getDB } from "../../config/db";

export interface ProductDocument extends Document {
  _id: ObjectId | string;
  title: string;
  description: string;
  price: number;
  comparePrice?: number;
  images: string[];
  categoryId: string | ObjectId;
  sellerId: string | ObjectId;
  status: "active" | "draft" | "archived";
  downloadUrl?: string;
  fileSize?: string;
  fileType?: string;
  tags?: string[];
  salesCount: number;
  rating: number;
  reviewsCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const productsCollection = () =>
  getDB().collection<ProductDocument>("products");

const createServiceError = (message: string, statusCode: number) => {
  return Object.assign(new Error(message), { statusCode });
};

export interface ListProductsQuery {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  sellerId?: string;
  status?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: string;
}

export const sanitizeProduct = (product: ProductDocument) => {
  return {
    ...product,
    id: product._id.toString(),
    categoryId: product.categoryId?.toString(),
    sellerId: product.sellerId?.toString(),
  };
};

export const listProductsService = async (
  query: ListProductsQuery,
  userRole?: string,
  userId?: string
) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 12));
  const skip = (page - 1) * limit;

  const filter: Filter<ProductDocument> = {};

  if (userRole === "admin") {
    if (query.status) {
      filter.status = query.status as ProductDocument["status"];
    }

    if (query.sellerId) {
      filter.sellerId = ObjectId.isValid(query.sellerId)
        ? new ObjectId(query.sellerId)
        : query.sellerId;
    }
  } else if (userRole === "seller" && userId) {
    filter.sellerId = ObjectId.isValid(userId)
      ? new ObjectId(userId)
      : userId;

    if (query.status) {
      filter.status = query.status as ProductDocument["status"];
    }
  } else {
    filter.status = "active";
  }

  if (query.category) {
    filter.categoryId = ObjectId.isValid(query.category)
      ? new ObjectId(query.category)
      : query.category;
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    const priceFilter: { $gte?: number; $lte?: number } = {};

    if (query.minPrice !== undefined) {
      priceFilter.$gte = Number(query.minPrice);
    }

    if (query.maxPrice !== undefined) {
      priceFilter.$lte = Number(query.maxPrice);
    }

    filter.price = priceFilter;
  }

  if (query.search) {
    const regex = new RegExp(query.search, "i");

    filter.$or = [
      { title: regex },
      { description: regex },
      { tags: regex as unknown as string },
    ];
  }

  let sort: Record<string, 1 | -1> = { createdAt: -1 };

  if (query.sort === "price_asc") {
    sort = { price: 1 };
  }

  if (query.sort === "price_desc") {
    sort = { price: -1 };
  }

  if (query.sort === "popular") {
    sort = { salesCount: -1, rating: -1 };
  }

  if (query.sort === "oldest") {
    sort = { createdAt: 1 };
  }

  const collection = productsCollection();

  const [products, total] = await Promise.all([
    collection.find(filter).sort(sort).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
  ]);

  return {
    products: products.map(sanitizeProduct),
    pagination: {
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
    },
  };
};

export const getProductByIdService = async (id: string) => {
  if (!ObjectId.isValid(id)) {
    throw createServiceError("Invalid product ID", 400);
  }

  const collection = productsCollection();

  const product = await collection.findOne({
    _id: new ObjectId(id),
  });

  if (!product) {
    throw createServiceError("Product not found", 404);
  }

  return sanitizeProduct(product);
};

export interface CreateProductInput {
  title: string;
  description: string;
  price: number;
  comparePrice?: number;
  images?: string[];
  categoryId: string;
  status?: "active" | "draft" | "archived";
  downloadUrl?: string;
  fileSize?: string;
  fileType?: string;
  tags?: string[];
}

export const createProductService = async (
  sellerId: string,
  input: CreateProductInput
) => {
  if (
    !input.title ||
    !input.description ||
    input.price === undefined ||
    !input.categoryId
  ) {
    throw createServiceError("Missing required product fields", 400);
  }

  if (!ObjectId.isValid(input.categoryId)) {
    throw createServiceError("Invalid category ID", 400);
  }

  const categoryCollection = getDB().collection("categories");

  const category = await categoryCollection.findOne({
    _id: new ObjectId(input.categoryId),
  });

  if (!category) {
    throw createServiceError("Category not found", 400);
  }

  const now = new Date();

  const newProduct = {
    title: input.title.trim(),
    description: input.description.trim(),
    price: Number(input.price),
    comparePrice:
      input.comparePrice !== undefined
        ? Number(input.comparePrice)
        : undefined,
    images:
      Array.isArray(input.images) && input.images.length > 0
        ? input.images
        : [],
    categoryId: new ObjectId(input.categoryId),
    sellerId: ObjectId.isValid(sellerId)
      ? new ObjectId(sellerId)
      : sellerId,
    status: input.status || "active",
    downloadUrl: input.downloadUrl || "",
    fileSize: input.fileSize || "",
    fileType: input.fileType || "",
    tags: Array.isArray(input.tags) ? input.tags : [],
    salesCount: 0,
    rating: 0,
    reviewsCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const collection = productsCollection();

  const result = await collection.insertOne(
    newProduct as unknown as ProductDocument
  );

  const created = await collection.findOne({
    _id: result.insertedId,
  });

  return sanitizeProduct(
    created || (newProduct as unknown as ProductDocument)
  );
};

export const updateProductService = async (
  productId: string,
  userId: string,
  userRole: string,
  input: Partial<CreateProductInput>
) => {
  if (!ObjectId.isValid(productId)) {
    throw createServiceError("Invalid product ID", 400);
  }

  const collection = productsCollection();
  const id = new ObjectId(productId);

  const product = await collection.findOne({
    _id: id,
  });

  if (!product) {
    throw createServiceError("Product not found", 404);
  }

  if (
    userRole !== "admin" &&
    product.sellerId.toString() !== userId
  ) {
    throw createServiceError(
      "Unauthorized to update this product",
      403
    );
  }

  const updateFields: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (input.title !== undefined) {
    updateFields.title = input.title.trim();
  }

  if (input.description !== undefined) {
    updateFields.description = input.description.trim();
  }

  if (input.price !== undefined) {
    updateFields.price = Number(input.price);
  }

  if (input.comparePrice !== undefined) {
    updateFields.comparePrice = Number(input.comparePrice);
  }

  if (input.images !== undefined) {
    updateFields.images = input.images;
  }

  if (input.status !== undefined) {
    updateFields.status = input.status;
  }

  if (input.downloadUrl !== undefined) {
    updateFields.downloadUrl = input.downloadUrl;
  }

  if (input.fileSize !== undefined) {
    updateFields.fileSize = input.fileSize;
  }

  if (input.fileType !== undefined) {
    updateFields.fileType = input.fileType;
  }

  if (input.tags !== undefined) {
    updateFields.tags = input.tags;
  }

  if (input.categoryId !== undefined) {
    if (!ObjectId.isValid(input.categoryId)) {
      throw createServiceError("Invalid category ID", 400);
    }

    const category = await getDB()
      .collection("categories")
      .findOne({
        _id: new ObjectId(input.categoryId),
      });

    if (!category) {
      throw createServiceError("Category not found", 400);
    }

    updateFields.categoryId = new ObjectId(input.categoryId);
  }

  await collection.updateOne(
    { _id: id },
    { $set: updateFields }
  );

  const updated = await collection.findOne({ _id: id });

  return sanitizeProduct(updated || product);
};

export const deleteProductService = async (
  productId: string,
  userId: string,
  userRole: string
) => {
  if (!ObjectId.isValid(productId)) {
    throw createServiceError("Invalid product ID", 400);
  }

  const collection = productsCollection();
  const id = new ObjectId(productId);

  const product = await collection.findOne({
    _id: id,
  });

  if (!product) {
    throw createServiceError("Product not found", 404);
  }

  if (
    userRole !== "admin" &&
    product.sellerId.toString() !== userId
  ) {
    throw createServiceError(
      "Unauthorized to delete this product",
      403
    );
  }

  await collection.deleteOne({ _id: id });

  return {
    message: "Product deleted successfully",
  };
};

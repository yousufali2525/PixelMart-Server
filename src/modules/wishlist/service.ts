import { Document, Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db";
import { sanitizeProduct } from "../products/service";

type ProductDocument = Document & { _id: ObjectId; status?: string };

const createServiceError = (message: string, statusCode: number) =>
  Object.assign(new Error(message), { statusCode });

const usersCollection = () => getDB().collection<Document>("users");
const productsCollection = () => getDB().collection<ProductDocument>("products");

const isId = (value: string): boolean => /^[a-f0-9]{24}$/i.test(value);

const findUserById = async (userId: string): Promise<Document | null> => {
  const users = usersCollection();
  const byString = await users.findOne({ _id: userId } as unknown as Filter<Document>);
  if (byString) return byString;
  if (isId(userId)) {
    return users.findOne({ _id: new ObjectId(userId) } as Filter<Document>);
  }
  return null;
};

const wishlistIds = (user: Document): string[] =>
  Array.isArray(user.wishlist)
    ? (user.wishlist as unknown[]).map((id) => String(id)).filter(isId)
    : [];

export const listWishlistService = async (userId: string) => {
  const user = await findUserById(userId);
  if (!user) {
    throw createServiceError("User not found", 404);
  }

  const ids = wishlistIds(user);
  if (ids.length === 0) {
    return { products: [], total: 0 };
  }

  const products = await productsCollection()
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, status: "approved" })
    .toArray();

  const byId = new Map(products.map((product) => [String(product._id), product]));

  return {
    products: ids.flatMap((id) => {
      const product = byId.get(id);
      return product ? [sanitizeProduct(product)] : [];
    }),
    total: products.length,
  };
};

export const addToWishlistService = async (userId: string, productId: string) => {
  if (!isId(productId)) {
    throw createServiceError("Invalid product ID", 400);
  }

  const product = await productsCollection().findOne({
    _id: new ObjectId(productId),
    status: "approved",
  });
  if (!product) {
    throw createServiceError("Approved product not found", 404);
  }

  const user = await findUserById(userId);
  if (!user) {
    throw createServiceError("User not found", 404);
  }

  await usersCollection().updateOne(
    { _id: user._id },
    { $addToSet: { wishlist: productId }, $set: { updatedAt: new Date() } }
  );

  return listWishlistService(userId);
};

export const removeFromWishlistService = async (userId: string, productId: string) => {
  if (!isId(productId)) {
    throw createServiceError("Invalid product ID", 400);
  }

  const user = await findUserById(userId);
  if (!user) {
    throw createServiceError("User not found", 404);
  }

  await usersCollection().updateOne(
    { _id: user._id },
    { $pull: { wishlist: { $eq: productId } }, $set: { updatedAt: new Date() } } as unknown as import("mongodb").UpdateFilter<Document>
  );

  return listWishlistService(userId);
};

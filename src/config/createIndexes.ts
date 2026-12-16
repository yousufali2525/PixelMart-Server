import { Db } from "mongodb";

export const createIndexes = async (db: Db): Promise<void> => {
  await Promise.all([
    db.collection("users").createIndex({ email: 1 }, { unique: true }),
    db.collection("sellerApplications").createIndex({ userId: 1 }, { unique: true }),
    db.collection("sellerApplications").createIndex({ status: 1 }),
    db.collection("products").createIndex({ sellerId: 1 }),
    db.collection("products").createIndex({ categoryId: 1 }),
    db.collection("products").createIndex({ status: 1 }),
    db.collection("orders").createIndex({ buyerId: 1 }),
    db.collection("orders").createIndex({ "items.sellerId": 1 }),
    db.collection("orders").createIndex({ status: 1 }),
    db.collection("reviews").createIndex({ productId: 1, buyerId: 1 }, { unique: true }),
    db.collection("reviews").createIndex({ productId: 1 }),
    db.collection("categories").createIndex({ slug: 1 }, { unique: true }),
  ]);
};

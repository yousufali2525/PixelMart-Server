import { Db } from "mongodb";

export const createIndexes = async (db: Db): Promise<void> => {
  const products = db.collection("products");
  const orders = db.collection("orders");

  await Promise.all([
    db.collection("users").createIndex({ email: 1 }, { unique: true }),
    db.collection("users").createIndex({ role: 1, createdAt: -1 }),
    db.collection("users").createIndex({ status: 1, createdAt: -1 }),
    db.collection("users").createIndex({ "coupons.code": 1 }, { sparse: true }),
    db.collection("users").createIndex({ usedCoupons: 1 }, { sparse: true }),

    db.collection("sellerApplications").createIndex({ userId: 1 }, { unique: true }),
    db.collection("sellerApplications").createIndex({ status: 1, createdAt: -1 }),

    products.createIndex({ status: 1, createdAt: -1 }),
    products.createIndex({ status: 1, totalSales: -1 }),
    products.createIndex({ status: 1, rating: -1 }),
    products.createIndex({ sellerId: 1, status: 1, createdAt: -1 }),
    products.createIndex({ sellerId: 1, createdAt: -1 }),
    products.createIndex({ categoryId: 1, status: 1, createdAt: -1 }),
    products.createIndex({ createdAt: -1 }),

    orders.createIndex({ buyerId: 1, createdAt: -1 }),
    orders.createIndex({ buyerId: 1, "payment.status": 1, createdAt: -1 }),
    orders.createIndex({ "payment.status": 1, createdAt: -1 }),
    orders.createIndex({ "payment.status": 1, "items.sellerId": 1, createdAt: -1 }),
    orders.createIndex({ buyerId: 1, "payment.status": 1, "items.productId": 1 }),
    orders.createIndex({ orderStatus: 1, createdAt: -1 }),
    orders.createIndex({ createdAt: -1 }),

    db.collection("reviews").createIndex({ productId: 1, buyerId: 1 }, { unique: true }),
    db.collection("reviews").createIndex({ productId: 1, status: 1, createdAt: -1 }),
    db.collection("reviews").createIndex({ buyerId: 1, createdAt: -1 }),
    db.collection("reviews").createIndex({ status: 1, createdAt: -1 }),

    db.collection("categories").createIndex({ slug: 1 }, { unique: true }),
  ]);
};
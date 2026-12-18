import { Db } from "mongodb";

export const createIndexes = async (db: Db): Promise<void> => {
  const products = db.collection("products");
  const textIndex = {
    name: "text",
    shortDescription: "text",
    description: "text",
    tags: "text",
    categoryName: "text",
    sellerName: "text",
  } as const;

  try {
    await products.createIndex(textIndex, { name: "products_text_search" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!message.toLowerCase().includes("already exists")) {
      const existing = await products.indexes();
      const hasTextIndex = existing.some((index) =>
        Object.values(index.key ?? {}).some((value) => value === "text")
      );
      if (!hasTextIndex) {
        throw error;
      }
    }
  }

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
    products.createIndex({ categoryId: 1, status: 1 }),
    products.createIndex({ tags: 1 }),

    db.collection("orders").createIndex({ buyerId: 1, createdAt: -1 }),
    db.collection("orders").createIndex({ "payment.status": 1, createdAt: -1 }),
    db.collection("orders").createIndex({ "items.sellerId": 1, "payment.status": 1 }),
    db.collection("orders").createIndex({ "items.productId": 1, buyerId: 1 }),
    db.collection("orders").createIndex({ orderId: 1 }),
    db.collection("orders").createIndex({ buyerEmail: 1 }),
    db.collection("orders").createIndex({ "payment.transactionId": 1 }),
    db.collection("orders").createIndex({ orderStatus: 1, createdAt: -1 }),

    db.collection("reviews").createIndex({ productId: 1, buyerId: 1 }, { unique: true }),
    db.collection("reviews").createIndex({ productId: 1, status: 1, createdAt: -1 }),
    db.collection("reviews").createIndex({ buyerId: 1, createdAt: -1 }),
    db.collection("reviews").createIndex({ status: 1, createdAt: -1 }),

    db.collection("categories").createIndex({ slug: 1 }, { unique: true }),
  ]);
};
import "dotenv/config";
import dns from "node:dns";
import type { IndexDescription, IndexDirection } from "mongodb";
import { connectDB, disconnectDB } from "../src/config/db";
import { createIndexes } from "../src/config/createIndexes";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

type ObsoleteIndex = {
  collection: string;
  name: string;
  key: Record<string, IndexDirection>;
};

const OBSOLETE_INDEXES: readonly ObsoleteIndex[] = [
  // products
  { collection: "products", name: "sellerId_1", key: { sellerId: 1 } },
  { collection: "products", name: "categoryId_1", key: { categoryId: 1 } },
  { collection: "products", name: "status_1", key: { status: 1 } },
  {
    collection: "products",
    name: "categoryId_1_status_1",
    key: { categoryId: 1, status: 1 },
  },
  { collection: "products", name: "tags_1", key: { tags: 1 } },
  {
    collection: "products",
    name: "products_text_search",
    key: { _fts: "text", _ftsx: 1 },
  },

  // orders
  {
    collection: "orders",
    name: "items.sellerId_1",
    key: { "items.sellerId": 1 },
  },
  { collection: "orders", name: "status_1", key: { status: 1 } },
  { collection: "orders", name: "buyerId_1", key: { buyerId: 1 } },
  {
    collection: "orders",
    name: "items.sellerId_1_payment.status_1",
    key: { "items.sellerId": 1, "payment.status": 1 },
  },
  {
    collection: "orders",
    name: "items.productId_1_buyerId_1",
    key: { "items.productId": 1, buyerId: 1 },
  },
  { collection: "orders", name: "orderId_1", key: { orderId: 1 } },
  {
    collection: "orders",
    name: "payment.transactionId_1",
    key: { "payment.transactionId": 1 },
  },
  { collection: "orders", name: "buyerEmail_1", key: { buyerEmail: 1 } },

  // reviews
  { collection: "reviews", name: "productId_1", key: { productId: 1 } },

  // sellerApplications
  { collection: "sellerApplications", name: "status_1", key: { status: 1 } },
];

const getKeyEntries = (
  key: IndexDescription["key"]
): Array<[string, IndexDirection]> =>
  key instanceof Map ? [...key.entries()] : Object.entries(key);

const hasSameKey = (
  actual: IndexDescription["key"],
  expected: ObsoleteIndex["key"]
): boolean => {
  const actualEntries = getKeyEntries(actual);
  const expectedEntries = Object.entries(expected);

  if (actualEntries.length !== expectedEntries.length) {
    return false;
  }

  return expectedEntries.every(([field, direction], position) => {
    const actualEntry = actualEntries[position];
    return (
      actualEntry !== undefined &&
      actualEntry[0] === field &&
      actualEntry[1] === direction
    );
  });
};

const redactMongoUris = (message: string): string =>
  message.replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[REDACTED_MONGODB_URI]");

const migrateIndexes = async (): Promise<void> => {
  const db = await connectDB();
  console.log("Connected to MongoDB");

  console.log("Ensuring required indexes from src/config/createIndexes.ts");
  await createIndexes(db);
  console.log("Required indexes are ready");

  const indexCache = new Map<string, IndexDescription[]>();
  let dropped = 0;
  let skipped = 0;

  for (const obsolete of OBSOLETE_INDEXES) {
    let indexes = indexCache.get(obsolete.collection);
    if (!indexes) {
      indexes = await db
        .collection(obsolete.collection)
        .listIndexes()
        .toArray();
      indexCache.set(obsolete.collection, indexes);
    }

    const existing = indexes.find((index) => index.name === obsolete.name);
    if (!existing) {
      console.log(
        `[skip] ${obsolete.collection}.${obsolete.name} is already absent`
      );
      skipped += 1;
      continue;
    }

    if (
      existing.name === "_id_" ||
      existing.unique === true ||
      !hasSameKey(existing.key, obsolete.key)
    ) {
      console.log(
        `[skip] ${obsolete.collection}.${obsolete.name} did not match the obsolete non-unique definition`
      );
      skipped += 1;
      continue;
    }

    await db.collection(obsolete.collection).dropIndex(obsolete.name);
    indexCache.set(
      obsolete.collection,
      indexes.filter((index) => index.name !== obsolete.name)
    );
    dropped += 1;
    console.log(`[drop] ${obsolete.collection}.${obsolete.name}`);
  }

  console.log(
    `Index migration complete. Dropped: ${dropped}. Skipped: ${skipped}.`
  );
};

migrateIndexes()
  .catch((error: unknown) => {
    const message =
      error instanceof Error ? error.message : "Unknown migration error";
    console.error("Index migration failed:", redactMongoUris(message));
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB().catch(() => undefined);
  });

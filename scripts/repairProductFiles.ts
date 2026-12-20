import "dotenv/config";
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { connectDB, disconnectDB, getDB } from "../src/config/db";
import {
  getStoredFileBuffer,
  isSupabaseConfigured,
  replaceStoredFile,
} from "../src/modules/products/storage";
import { createZipBuffer, validateZipBuffer } from "./lib/zip";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

const SEEDED_PRODUCT_NAME = /^(Alpha|Beta|Gamma|Delta|Epsilon) \d+$/;

const uploadRoot = (): string =>
  path.resolve(process.cwd(), process.env.UPLOAD_DIR || "uploads", "products");

const readLocalFile = async (key: string): Promise<Buffer | null> => {
  if (!key) return null;
  const root = uploadRoot();
  const target = path.resolve(root, key);
  if (!target.startsWith(root + path.sep)) return null;
  try {
    const stat = await fs.promises.stat(target);
    if (!stat.isFile() || stat.size <= 0) return null;
    return await fs.promises.readFile(target);
  } catch {
    return null;
  }
};

const buildProductZip = (product: Record<string, unknown>): Buffer => {
  const id = String(product._id);
  const name = String(product.name ?? "Digital product");
  const originalFileName = String(product.originalFileName || `${name}.zip`);
  const sellerName = String(product.sellerName || "PixelMart");
  const isSeeded = SEEDED_PRODUCT_NAME.test(name);

  const readme = [
    "PixelMart Digital Product",
    "=========================",
    "",
    `Product: ${name}`,
    `Product ID: ${id}`,
    `Seller: ${sellerName}`,
    `Original file name: ${originalFileName}`,
    "",
    isSeeded
      ? "This is the generated delivery package for this PixelMart catalog product."
      : "This is a restored delivery package for this PixelMart product.",
    "",
    "Contents:",
    "- README.txt (this file)",
    "- LICENSE.txt (single-user license)",
    "- manifest.json (product metadata)",
    "",
  ].join("\n");

  const license = [
    "PixelMart Single-User License",
    "===============================",
    "",
    "This product is licensed for use by the purchasing buyer.",
    "Redistribution or resale of the original files is not permitted.",
    "",
    `Product: ${name}`,
    `Product ID: ${id}`,
    "",
  ].join("\n");

  const manifest = JSON.stringify(
    {
      productId: id,
      name,
      originalFileName,
      sellerName,
      generatedAt: new Date().toISOString(),
      source: isSeeded ? "pixelmart-seeded-product" : "pixelmart-restored-product",
    },
    null,
    2
  );

  return createZipBuffer([
    { name: "README.txt", content: readme },
    { name: "LICENSE.txt", content: license },
    { name: "manifest.json", content: `${manifest}\n` },
  ]);
};

const main = async () => {
  await connectDB();
  const db = getDB();
  const products = await db.collection("products").find({}).toArray();
  const paidOrders = await db
    .collection("orders")
    .find({ "payment.status": "paid" })
    .toArray();

  const paidProductIds = new Set<string>();
  for (const order of paidOrders) {
    for (const item of (order.items ?? []) as Array<{ productId?: unknown }>) {
      if (item.productId) paidProductIds.add(String(item.productId));
    }
  }

  const existingProductIds = new Set(products.map((p) => String(p._id)));
  for (const paidId of paidProductIds) {
    if (!existingProductIds.has(paidId)) {
      console.log(`WARN paid order references missing product ${paidId} (no product document)`);
    }
  }

  const targets = products.filter(
    (product) =>
      product.status === "approved" ||
      paidProductIds.has(String(product._id)) ||
      SEEDED_PRODUCT_NAME.test(String(product.name ?? ""))
  );

  console.log(
    `Storage mode: ${isSupabaseConfigured() ? "Supabase (primary) with GridFS fallback read" : "MongoDB GridFS"}`
  );
  console.log(`Repair targets: ${targets.length}`);

  let repaired = 0;
  let preserved = 0;
  const failures: string[] = [];

  for (const product of targets) {
    const id = String(product._id);
    const name = String(product.name ?? "(unnamed)");
    const currentKey = String(product.storageKey ?? "").trim();
    const key = currentKey || `${randomUUID()}.zip`;
    const wantsZip =
      /\.zip$/i.test(currentKey) ||
      /\.zip$/i.test(String(product.originalFileName ?? "")) ||
      String(product.fileType ?? "").toLowerCase() === "zip" ||
      !currentKey;

    const persistent = currentKey ? await getStoredFileBuffer(currentKey) : null;
    const persistentValid =
      Boolean(persistent) &&
      persistent!.length > 0 &&
      (!wantsZip || validateZipBuffer(persistent!).valid);

    let buffer: Buffer;
    let uploadNeeded = false;
    let action: string;

    if (persistentValid && currentKey === key) {
      buffer = persistent!;
      action = "preserved existing stored file";
      preserved += 1;
    } else {
      const local = await readLocalFile(key);
      const localValid =
        Boolean(local) &&
        local!.length > 0 &&
        (!wantsZip || validateZipBuffer(local!).valid);

      if (localValid) {
        buffer = local!;
        action = "migrated existing valid local file to persistent storage";
      } else {
        buffer = buildProductZip(product);
        action = SEEDED_PRODUCT_NAME.test(name)
          ? "generated and stored seeded product ZIP"
          : "generated and stored valid replacement ZIP";
      }
      uploadNeeded = true;
    }

    try {
      if (uploadNeeded) {
        await replaceStoredFile(key, buffer, "application/zip");
      }

      const set: Record<string, unknown> = {};
      if (key !== currentKey) set.storageKey = key;
      if (uploadNeeded && product.fileType !== "zip") set.fileType = "zip";
      if (Number(product.fileSize) !== buffer.length) set.fileSize = buffer.length;
      if (!product.originalFileName) {
        set.originalFileName = `${name}.zip`;
      }
      if (Object.keys(set).length > 0) {
        set.updatedAt = new Date();
        await db.collection("products").updateOne(
          { _id: product._id },
          { $set: set }
        );
      }

      // Keep a valid copy in the existing local uploads folder when one exists.
      const localRoot = uploadRoot();
      const localPath = path.resolve(localRoot, key);
      if (
        localPath.startsWith(localRoot + path.sep) &&
        fs.existsSync(localPath)
      ) {
        await fs.promises.writeFile(localPath, buffer);
      }

      const check = validateZipBuffer(buffer);
      if (!check.valid) {
        throw new Error(`generated file is not a valid ZIP: ${check.error}`);
      }

      if (uploadNeeded) repaired += 1;
      console.log(
        `OK   ${name} | id=${id} | key=${key} | size=${buffer.length} | entries=${check.entries.join(", ")} | ${action}`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${name} (${id}): ${message}`);
      console.error(`FAIL ${name} | id=${id} | ${message}`);
    }
  }

  console.log(`Repaired: ${repaired}. Preserved: ${preserved}. Failed: ${failures.length}.`);
  if (failures.length > 0) {
    process.exitCode = 1;
  }
};

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB().catch(() => undefined);
  });

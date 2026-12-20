import "dotenv/config";
import dns from "node:dns";
import fs from "node:fs";
import { ObjectId } from "mongodb";
import { connectDB, disconnectDB, getDB } from "../src/config/db";
import {
  getDownloadService,
  listDownloadsService,
} from "../src/modules/orders/service";
import {
  getStoredFileBuffer,
  isStoredFileAvailable,
  isSupabaseConfigured,
} from "../src/modules/products/storage";
import { validateZipBuffer } from "./lib/zip";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

const results: string[] = [];
const failures: string[] = [];

const check = (condition: boolean, label: string, detail = ""): void => {
  if (condition) {
    results.push(`PASS ${label}${detail ? ` | ${detail}` : ""}`);
  } else {
    failures.push(`FAIL ${label}${detail ? ` | ${detail}` : ""}`);
  }
};

const expectDenied = async (
  label: string,
  buyerId: string,
  productId: string
): Promise<void> => {
  try {
    await getDownloadService(buyerId, productId);
    check(false, label, "download unexpectedly allowed");
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    check(
      statusCode === 403,
      label,
      `statusCode=${statusCode ?? "none"} message=${error instanceof Error ? error.message : String(error)}`
    );
  }
};

const main = async () => {
  await connectDB();
  const db = getDB();
  console.log(
    `Storage mode: ${isSupabaseConfigured() ? "Supabase primary + GridFS fallback" : "MongoDB GridFS"}`
  );

  const approved = await db
    .collection("products")
    .find({ status: "approved" })
    .sort({ name: 1 })
    .toArray();

  console.log(`\n== Product file integrity (${approved.length} approved products) ==`);
  for (const product of approved) {
    const id = String(product._id);
    const name = String(product.name);
    const key = String(product.storageKey ?? "");
    const buffer = await getStoredFileBuffer(key);
    const zip = buffer ? validateZipBuffer(buffer) : { valid: false, entries: [], error: "missing" };
    const available = await isStoredFileAvailable(key);
    check(Boolean(key), `${name}: storageKey present`, key);
    check(Boolean(buffer), `${name}: persistent file exists`);
    check(zip.valid, `${name}: valid ZIP archive`, zip.error ?? `entries=${zip.entries.join(",")}`);
    check(
      Boolean(buffer) && buffer.length === Number(product.fileSize),
      `${name}: metadata fileSize matches`,
      `metadata=${product.fileSize} actual=${buffer?.length ?? 0}`
    );
    check(product.fileType === "zip", `${name}: metadata fileType is zip`, String(product.fileType));
    check(available, `${name}: isStoredFileAvailable true`);
  }

  console.log("\n== Buyer downloads listing availability ==");
  const mainBuyer = "6b26940773ac5f119cbc9009";
  const mainRows = await listDownloadsService(mainBuyer);
  const byId = new Map(mainRows.map((row) => [String(row.productId), row]));
  const expectedTrue = [
    "6b24a9e826af1e887b900811", // Delta 902082
    "6b24a9e926af1e887b900812", // Epsilon 902082
    "6b26f794d52862c2e8169715", // Test Upload 2 (manual upload)
  ];
  for (const productId of expectedTrue) {
    const row = byId.get(productId);
    check(
      Boolean(row) && row?.available === true && row?.fileType === "zip" && Number(row?.fileSize) > 9,
      `listing available for purchased product ${productId}`,
      JSON.stringify(row ?? null)
    );
  }
  const deletedRow = byId.get("6b2691cb73ac5f119cbc9007");
  check(
    Boolean(deletedRow) && deletedRow?.available === false,
    "listing marks deleted product unavailable",
    JSON.stringify(deletedRow ?? null)
  );
  check(
    !("storageKey" in (mainRows[0] ?? {})),
    "listing does not expose storageKey"
  );

  const secondBuyer = "6b26690ba7762a880adcd5a1";
  const secondRows = await listDownloadsService(secondBuyer);
  const secondById = new Map(secondRows.map((row) => [String(row.productId), row]));
  check(
    secondById.get("6b24a9e826af1e887b900811")?.available === true,
    "second buyer Delta listing available"
  );
  check(
    secondById.get("6b24a9e926af1e887b900812")?.available === true,
    "second buyer Epsilon listing available"
  );

  console.log("\n== Authorized paid downloads (service level) ==");
  const expectedFiles: Array<[string, string, string]> = [
    ["6b24a9e826af1e887b900811", "Delta 902082.zip", "Delta 902082"],
    ["6b24a9e926af1e887b900812", "Epsilon 902082.zip", "Epsilon 902082"],
    ["6b26f794d52862c2e8169715", "pixelmart-test-ui-kit.zip", "Test Upload 2"],
  ];
  for (const [productId, expectedName, label] of expectedFiles) {
    try {
      const download = await getDownloadService(mainBuyer, productId);
      const fileBuffer = await fs.promises.readFile(download.filePath);
      const zip = validateZipBuffer(fileBuffer);
      const product = await db.collection("products").findOne({
        _id: new ObjectId(productId),
      });
      const storedBuffer = product
        ? await getStoredFileBuffer(String(product.storageKey))
        : null;
      check(
        download.fileName === expectedName,
        `${label}: download fileName`,
        download.fileName
      );
      check(zip.valid, `${label}: downloaded file is valid ZIP`, zip.error ?? `entries=${zip.entries.join(",")}`);
      check(
        Boolean(storedBuffer) && fileBuffer.equals(storedBuffer),
        `${label}: downloaded bytes match persisted storage`,
        `bytes=${fileBuffer.length}`
      );
      await fs.promises.unlink(download.filePath).catch(() => undefined);
    } catch (error) {
      check(false, `${label}: authorized download`, error instanceof Error ? error.message : String(error));
    }
  }

  console.log("\n== Unauthorized / unpaid download denial ==");
  await expectDenied(
    "pending order cannot download Gamma 902082",
    mainBuyer,
    "6b24a9e726af1e887b900810"
  );
  await expectDenied(
    "failed order cannot download Alpha 704567",
    mainBuyer,
    "6b24a9284fe571b837dc98e5"
  );
  await expectDenied(
    "pending order cannot download Delta 902082",
    "6b24a9214fe571b837dc98dc",
    "6b24a9e826af1e887b900811"
  );
  await expectDenied(
    "buyer without purchase cannot download Epsilon 902082",
    "6b24a9214fe571b837dc98dc",
    "6b24a9e926af1e887b900812"
  );

  for (const line of results) console.log(line);
  for (const line of failures) console.error(line);
  console.log(`\nService checks: ${results.length} passed, ${failures.length} failed.`);
  if (failures.length > 0) process.exitCode = 1;
};

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB().catch(() => undefined);
  });

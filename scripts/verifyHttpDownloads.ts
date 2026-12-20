import "dotenv/config";
import dns from "node:dns";
import { ObjectId } from "mongodb";
import { serializeSignedCookie } from "better-call";
import { connectDB, disconnectDB, getDB } from "../src/config/db";
import { getStoredFileBuffer } from "../src/modules/products/storage";
import { validateZipBuffer } from "./lib/zip";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

const baseUrl = (process.env.VERIFY_BASE_URL || "http://127.0.0.1:5055").replace(/\/+$/, "");
const buyerId = "6b26940773ac5f119cbc9009";

const passed: string[] = [];
const failed: string[] = [];

const check = (condition: boolean, label: string, detail = ""): void => {
  if (condition) {
    passed.push(`PASS ${label}${detail ? ` | ${detail}` : ""}`);
  } else {
    failed.push(`FAIL ${label}${detail ? ` | ${detail}` : ""}`);
  }
};

const main = async () => {
  await connectDB();
  const db = getDB();

  const sessions = await db
    .collection("sessions")
    .find({ userId: { $in: [new ObjectId(buyerId), buyerId] } as never })
    .toArray();
  const activeSessions = sessions
    .filter((item) => {
      const expires =
        item.expiresAt instanceof Date
          ? item.expiresAt.getTime()
          : Date.parse(String(item.expiresAt ?? ""));
      return Number.isFinite(expires) && expires > Date.now();
    })
    .sort((a, b) => {
      const ae = a.expiresAt instanceof Date ? a.expiresAt.getTime() : Date.parse(String(a.expiresAt));
      const be = b.expiresAt instanceof Date ? b.expiresAt.getTime() : Date.parse(String(b.expiresAt));
      return be - ae;
    });
  const token = activeSessions[0]?.token;
  if (typeof token !== "string" || !token) {
    throw new Error("No active session found for HTTP verification buyer");
  }
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  const signed = (await serializeSignedCookie("", token, secret)).replace("=", "");
  const authHeaders = { Authorization: `Bearer ${signed}` };

  console.log(`HTTP verification base URL: ${baseUrl}`);

  const health = await fetch(`${baseUrl}/api/health`);
  check(health.status === 200, "GET /api/health returns 200", `status=${health.status}`);

  const listingResponse = await fetch(`${baseUrl}/api/orders/downloads`, {
    headers: authHeaders,
  });
  const listingBody = (await listingResponse.json()) as {
    success?: boolean;
    data?: Array<Record<string, unknown>>;
  };
  check(
    listingResponse.status === 200 && listingBody.success === true && Array.isArray(listingBody.data),
    "GET /api/orders/downloads authenticated returns 200 JSON",
    `status=${listingResponse.status}`
  );

  const expectedDownloads: Array<{
    productId: string;
    name: string;
    fileName: string;
  }> = [
    { productId: "6b24a9e826af1e887b900811", name: "Delta 902082", fileName: "Delta 902082.zip" },
    { productId: "6b24a9e926af1e887b900812", name: "Epsilon 902082", fileName: "Epsilon 902082.zip" },
    { productId: "6b26f794d52862c2e8169715", name: "Test Upload 2", fileName: "pixelmart-test-ui-kit.zip" },
  ];

  for (const expected of expectedDownloads) {
    const row = (listingBody.data ?? []).find(
      (item) => String(item.productId) === expected.productId
    );
    check(
      Boolean(row) && row?.available === true && row?.fileType === "zip" && Number(row?.fileSize) > 9,
      `listing shows ${expected.name} available with zip metadata`,
      JSON.stringify(row ?? null)
    );

    const product = await db.collection("products").findOne({
      _id: new ObjectId(expected.productId),
    });
    const stored = product ? await getStoredFileBuffer(String(product.storageKey)) : null;

    const response = await fetch(
      `${baseUrl}/api/orders/download/${expected.productId}`,
      { headers: authHeaders }
    );
    const body = Buffer.from(await response.arrayBuffer());
    const zip = validateZipBuffer(body);
    const disposition = response.headers.get("content-disposition") ?? "";

    check(
      response.status === 200,
      `GET /api/orders/download/${expected.productId} (${expected.name}) returns HTTP 200`,
      `status=${response.status} contentType=${response.headers.get("content-type")} bytes=${body.length}`
    );
    check(zip.valid, `${expected.name}: HTTP response body is valid ZIP`, zip.error ?? `entries=${zip.entries.join(",")}`);
    check(
      Boolean(stored) && body.equals(stored),
      `${expected.name}: HTTP response bytes match stored object`,
      `bytes=${body.length}`
    );
    check(
      disposition.includes(expected.fileName),
      `${expected.name}: Content-Disposition filename`,
      disposition
    );
    check(
      Number(response.headers.get("content-length")) === body.length,
      `${expected.name}: Content-Length matches body`,
      `header=${response.headers.get("content-length")} actual=${body.length}`
    );
  }

  const unauthenticated = await fetch(
    `${baseUrl}/api/orders/download/6b24a9e926af1e887b900812`
  );
  check(
    unauthenticated.status === 401,
    "unauthenticated download returns 401",
    `status=${unauthenticated.status}`
  );

  const pending = await fetch(
    `${baseUrl}/api/orders/download/6b24a9e726af1e887b900810`,
    { headers: authHeaders }
  );
  check(
    pending.status === 403,
    "pending unpaid order download (Gamma 902082) returns 403",
    `status=${pending.status}`
  );

  const failedPayment = await fetch(
    `${baseUrl}/api/orders/download/6b24a9284fe571b837dc98e5`,
    { headers: authHeaders }
  );
  check(
    failedPayment.status === 403,
    "failed payment order download (Alpha 704567) returns 403",
    `status=${failedPayment.status}`
  );

  for (const line of passed) console.log(line);
  for (const line of failed) console.error(line);
  console.log(`\nHTTP checks: ${passed.length} passed, ${failed.length} failed.`);
  if (failed.length > 0) process.exitCode = 1;
};

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB().catch(() => undefined);
  });

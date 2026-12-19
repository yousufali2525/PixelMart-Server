import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

const getClient = (): SupabaseClient => {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw Object.assign(new Error("File storage is not configured"), {
      statusCode: 500,
    });
  }
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
};

const bucketName = (): string => process.env.SUPABASE_BUCKET || "product-files";

export const uploadToStorage = async (
  key: string,
  buffer: Buffer,
  contentType?: string
): Promise<void> => {
  const { error } = await getClient()
    .storage.from(bucketName())
    .upload(key, buffer, {
      contentType: contentType || "application/octet-stream",
      upsert: false,
    });
  if (error) {
    throw Object.assign(new Error("Failed to store product file"), {
      statusCode: 500,
    });
  }
};

export const deleteFromStorage = async (key: string): Promise<void> => {
  try {
    await getClient().storage.from(bucketName()).remove([key]);
  } catch {
    // ignore: deleting a missing file must not break the request
  }
};

// Downloads a private file from storage into a temp file and returns its path.
// The temp file is removed automatically after 5 minutes.
export const downloadStoredFileToTemp = async (
  key: string
): Promise<string | null> => {
  try {
    const { data, error } = await getClient()
      .storage.from(bucketName())
      .download(key);
    if (error || !data) return null;

    const buffer = Buffer.from(await data.arrayBuffer());
    const filePath = path.join(os.tmpdir(), `${randomUUID()}${path.extname(key)}`);
    await fs.promises.writeFile(filePath, buffer);

    setTimeout(() => {
      fs.promises.unlink(filePath).catch(() => undefined);
    }, 5 * 60 * 1000).unref();

    return filePath;
  } catch {
    return null;
  }
};

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { GridFSBucket } from "mongodb";
import { connectDB, getDB } from "../../config/db";

let client: SupabaseClient | null = null;

type SupabaseConfig = { url: string; key: string };

const supabaseConfig = (): SupabaseConfig | null => {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url, key } : null;
};

export const isSupabaseConfigured = (): boolean => supabaseConfig() !== null;

const getClient = (): SupabaseClient => {
  if (client) return client;
  const config = supabaseConfig();
  if (!config) {
    throw Object.assign(new Error("File storage is not configured"), {
      statusCode: 500,
    });
  }
  client = createClient(config.url, config.key, { auth: { persistSession: false } });
  return client;
};

const bucketName = (): string => process.env.SUPABASE_BUCKET || "product-files";

const gridFsBucketName = (): string =>
  process.env.GRIDFS_BUCKET || "productFiles";

const getGridFsBucket = async (): Promise<GridFSBucket> => {
  await connectDB();
  return new GridFSBucket(getDB(), { bucketName: gridFsBucketName() });
};

const storageError = (): Error =>
  Object.assign(new Error("Failed to store product file"), {
    statusCode: 500,
  });

const saveToGridFs = async (
  key: string,
  buffer: Buffer,
  contentType?: string
): Promise<void> => {
  const bucket = await getGridFsBucket();
  const existing = await bucket.find({ filename: key }).toArray();
  for (const file of existing) {
    try {
      await bucket.delete(file._id);
    } catch {
      // ignore stale revision cleanup failures
    }
  }

  await new Promise<void>((resolve, reject) => {
    const upload = bucket.openUploadStream(key, {
      metadata: { contentType: contentType || "application/octet-stream" },
    });
    upload.on("error", reject);
    upload.on("finish", () => resolve());
    upload.end(buffer);
  });
};

const readFromGridFs = async (key: string): Promise<Buffer | null> => {
  try {
    const bucket = await getGridFsBucket();
    const files = await bucket
      .find({ filename: key })
      .sort({ uploadDate: -1 })
      .limit(1)
      .toArray();
    const file = files[0];
    if (!file || Number(file.length) <= 0) return null;

    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const stream = bucket.openDownloadStream(file._id);
      stream.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      stream.on("error", reject);
      stream.on("end", () => resolve());
    });
    return Buffer.concat(chunks);
  } catch {
    return null;
  }
};

const gridFsFileExists = async (key: string): Promise<boolean> => {
  try {
    const bucket = await getGridFsBucket();
    const files = await bucket.find({ filename: key }).limit(1).toArray();
    return Boolean(files[0] && Number(files[0].length) > 0);
  } catch {
    return false;
  }
};

export const uploadToStorage = async (
  key: string,
  buffer: Buffer,
  contentType?: string
): Promise<void> => {
  if (isSupabaseConfigured()) {
    const { error } = await getClient()
      .storage.from(bucketName())
      .upload(key, buffer, {
        contentType: contentType || "application/octet-stream",
        upsert: false,
      });
    if (error) throw storageError();
    return;
  }

  try {
    await saveToGridFs(key, buffer, contentType);
  } catch {
    throw storageError();
  }
};

export const replaceStoredFile = async (
  key: string,
  buffer: Buffer,
  contentType?: string
): Promise<void> => {
  if (isSupabaseConfigured()) {
    const { error } = await getClient()
      .storage.from(bucketName())
      .upload(key, buffer, {
        contentType: contentType || "application/octet-stream",
        upsert: true,
      });
    if (error) throw storageError();
    return;
  }

  try {
    await saveToGridFs(key, buffer, contentType);
  } catch {
    throw storageError();
  }
};

export const deleteFromStorage = async (key: string): Promise<void> => {
  if (!key) return;

  if (isSupabaseConfigured()) {
    try {
      await getClient().storage.from(bucketName()).remove([key]);
    } catch {
      // ignore: deleting a missing file must not break the request
    }
  }

  try {
    const bucket = await getGridFsBucket();
    const existing = await bucket.find({ filename: key }).toArray();
    for (const file of existing) {
      try {
        await bucket.delete(file._id);
      } catch {
        // ignore: deleting a missing file must not break the request
      }
    }
  } catch {
    // ignore: deleting a missing file must not break the request
  }
};

export const getStoredFileBuffer = async (
  key: string
): Promise<Buffer | null> => {
  if (!key) return null;

  if (isSupabaseConfigured()) {
    try {
      const { data, error } = await getClient()
        .storage.from(bucketName())
        .download(key);
      if (!error && data) {
        const buffer = Buffer.from(await data.arrayBuffer());
        if (buffer.length > 0) return buffer;
      }
    } catch {
      // fall through to GridFS
    }
  }

  return readFromGridFs(key);
};

export const isStoredFileAvailable = async (key: string): Promise<boolean> => {
  if (!key) return false;

  if (isSupabaseConfigured()) {
    try {
      const { data, error } = await getClient()
        .storage.from(bucketName())
        .exists(key);
      if (!error && data) return true;
    } catch {
      // fall through to GridFS
    }
  }

  return gridFsFileExists(key);
};

// Downloads a private file from storage into a temp file and returns its path.
// The temp file is removed automatically after 5 minutes.
export const downloadStoredFileToTemp = async (
  key: string
): Promise<string | null> => {
  const buffer = await getStoredFileBuffer(key);
  if (!buffer) return null;

  try {
    const filePath = path.join(
      os.tmpdir(),
      `${randomUUID()}${path.extname(key)}`
    );
    await fs.promises.writeFile(filePath, buffer);

    setTimeout(() => {
      fs.promises.unlink(filePath).catch(() => undefined);
    }, 5 * 60 * 1000).unref();

    return filePath;
  } catch {
    return null;
  }
};

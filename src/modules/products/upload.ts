import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import multer, { MulterError } from "multer";
import { NextFunction, Request, Response } from "express";

const ALLOWED_EXTENSIONS = [
  ".zip",
  ".rar",
  ".7z",
  ".pdf",
  ".psd",
  ".ai",
  ".eps",
  ".fig",
  ".sketch",
  ".xd",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".epub",
  ".pptx",
  ".key",
];

const uploadRoot = (): string =>
  path.resolve(process.cwd(), process.env.UPLOAD_DIR as string, "products");

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = uploadRoot();
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
  },
});

const maxFileSize = (): number => {
  const value = Number(process.env.MAX_FILE_SIZE);
  if (!Number.isFinite(value) || value <= 0) {
    throw Object.assign(new Error("MAX_FILE_SIZE must be a positive number"), {
      statusCode: 500,
    });
  }
  return value;
};

const getUpload = () =>
  multer({
    storage,
    limits: { fileSize: maxFileSize(), files: 1 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        cb(
          Object.assign(new Error(`File type ${ext || "unknown"} is not allowed`), {
            statusCode: 400,
          })
        );
        return;
      }
      cb(null, true);
    },
  });

export const uploadProductFile = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  getUpload().single("file")(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof MulterError) {
      const configuredMax = Number(process.env.MAX_FILE_SIZE);
      const maxMb = Number.isFinite(configuredMax) && configuredMax > 0
        ? Math.round(configuredMax / 1024 / 1024)
        : null;
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? `File is too large${maxMb ? ` (max ${maxMb} MB)` : ""}`
          : err.message;
      next(Object.assign(new Error(message), { statusCode: 400 }));
      return;
    }
    next(err);
  });
};

export const getProductUploadLimits = () => ({
  allowedExtensions: [...ALLOWED_EXTENSIONS],
  maxFileSize: maxFileSize(),
});

export const removeStoredFile = async (storageKey?: string): Promise<void> => {
  if (!storageKey) return;
  const root = uploadRoot();
  const target = path.resolve(root, storageKey);
  if (!target.startsWith(root + path.sep)) return;
  await fs.promises.unlink(target).catch(() => undefined);
};
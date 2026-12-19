import path from "node:path";
import { randomUUID } from "node:crypto";
import multer, { MulterError } from "multer";
import { NextFunction, Request, Response } from "express";
import { deleteFromStorage, uploadToStorage } from "./storage";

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

const storage = multer.memoryStorage();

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

const saveToStorage = async (req: Request): Promise<void> => {
  const file = req.file;
  if (!file) return;
  const key = `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`;
  await uploadToStorage(key, file.buffer, file.mimetype);
  file.filename = key;
};

export const uploadProductFile = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  getUpload().single("file")(req, res, (err: unknown) => {
    if (!err) {
      saveToStorage(req)
        .then(() => next())
        .catch(next);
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
  await deleteFromStorage(storageKey);
};

import { Request, RequestHandler, Response } from "express";
import {
  approveProductService,
  archiveProductByAdminService,
  archiveSellerProductService,
  compareProductsService,
  createProductService,
  deleteProductByAdminService,
  getAdminProductService,
  getFeaturedCreatorsService,
  getFeaturedProductsService,
  getPublicProductService,
  getRecentProductsService,
  getSellerProductService,
  getTrendingProductsService,
  listAdminProductsService,
  listPublicProductsService,
  listSellerProductsService,
  rejectProductService,
  updateSellerProductService,
} from "./service";
import { removeStoredFile, getProductUploadLimits } from "./upload";

const handle =
  (fn: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

const query = (req: Request): Record<string, unknown> =>
  req.query as Record<string, unknown>;

const body = (req: Request): Record<string, unknown> =>
  (req.body ?? {}) as Record<string, unknown>;

const paramId = (req: Request): string => String(req.params.id);

export const listProducts = handle(async (req, res) => {
  const data = await listPublicProductsService(query(req));
  res.json({ success: true, data });
});

export const getFeatured = handle(async (_req, res) => {
  res.json({ success: true, data: await getFeaturedProductsService() });
});

export const getTrending = handle(async (_req, res) => {
  res.json({ success: true, data: await getTrendingProductsService() });
});

export const getRecent = handle(async (_req, res) => {
  res.json({ success: true, data: await getRecentProductsService() });
});

export const getCreators = handle(async (_req, res) => {
  res.json({ success: true, data: await getFeaturedCreatorsService() });
});

export const getProduct = handle(async (req, res) => {
  res.json({ success: true, data: await getPublicProductService(paramId(req)) });
});

export const compareProducts = handle(async (req, res) => {
  res.json({
    success: true,
    data: await compareProductsService(body(req).productIds ?? body(req).ids),
  });
});

export const createProduct = handle(async (req, res) => {
  try {
    const data = await createProductService(req.user!.id, body(req), req.file);
    res.status(201).json({
      success: true,
      message: "Product submitted for approval",
      data,
    });
  } catch (error) {
    await removeStoredFile(req.file?.filename);
    throw error;
  }
});

export const getUploadLimits = handle(async (_req, res) => {
  res.json({ success: true, data: getProductUploadLimits() });
});

export const listMyProducts = handle(async (req, res) => {
  const data = await listSellerProductsService(req.user!.id, query(req));
  res.json({ success: true, data });
});

export const getMyProduct = handle(async (req, res) => {
  const data = await getSellerProductService(paramId(req), req.user!.id);
  res.json({ success: true, data });
});

export const updateMyProduct = handle(async (req, res) => {
  try {
    const data = await updateSellerProductService(
      paramId(req),
      req.user!.id,
      body(req),
      req.file
    );
    res.json({ success: true, message: "Product updated", data });
  } catch (error) {
    await removeStoredFile(req.file?.filename);
    throw error;
  }
});

export const archiveMyProduct = handle(async (req, res) => {
  const data = await archiveSellerProductService(paramId(req), req.user!.id);
  res.json({ success: true, ...data });
});

export const adminListProducts = handle(async (req, res) => {
  res.json({ success: true, data: await listAdminProductsService(query(req)) });
});

export const adminGetProduct = handle(async (req, res) => {
  res.json({ success: true, data: await getAdminProductService(paramId(req)) });
});

export const adminApproveProduct = handle(async (req, res) => {
  const data = await approveProductService(paramId(req));
  res.json({ success: true, message: "Product approved", data });
});

export const adminRejectProduct = handle(async (req, res) => {
  const data = await rejectProductService(paramId(req), body(req).reason);
  res.json({ success: true, message: "Product rejected", data });
});

export const adminArchiveProduct = handle(async (req, res) => {
  const data = await archiveProductByAdminService(paramId(req));
  res.json({ success: true, message: "Product archived", data });
});

export const adminDeleteProduct = handle(async (req, res) => {
  const data = await deleteProductByAdminService(paramId(req));
  res.json({ success: true, ...data });
});
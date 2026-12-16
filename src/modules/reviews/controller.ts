import { Request, RequestHandler, Response } from "express";
import {
  createReviewService,
  deleteReviewService,
  listAdminReviewsService,
  listLatestReviewsService,
  listMyReviewsService,
  listProductReviewsService,
  listSellerReviewsService,
  removeReviewByAdminService,
  updateReviewService,
} from "./service";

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

export const getLatestReviews = handle(async (_req, res) => {
  res.json({ success: true, data: await listLatestReviewsService() });
});

export const getProductReviews = handle(async (req, res) => {
  const data = await listProductReviewsService(String(req.params.productId), query(req));
  res.json({ success: true, data });
});

export const createReview = handle(async (req, res) => {
  const data = await createReviewService(
    req.user!.id,
    String(req.params.productId),
    body(req)
  );
  res.status(201).json({ success: true, message: "Review submitted", data });
});

export const updateReview = handle(async (req, res) => {
  const data = await updateReviewService(req.user!.id, paramId(req), body(req));
  res.json({ success: true, message: "Review updated", data });
});

export const deleteReview = handle(async (req, res) => {
  const data = await deleteReviewService(req.user!.id, paramId(req));
  res.json({ success: true, ...data });
});

export const listMyReviews = handle(async (req, res) => {
  const data = await listMyReviewsService(req.user!.id, query(req));
  res.json({ success: true, data });
});

export const listSellerReviews = handle(async (req, res) => {
  const data = await listSellerReviewsService(req.user!.id, query(req));
  res.json({ success: true, data });
});

export const adminListReviews = handle(async (req, res) => {
  res.json({ success: true, data: await listAdminReviewsService(query(req)) });
});

export const adminRemoveReview = handle(async (req, res) => {
  const data = await removeReviewByAdminService(
    paramId(req),
    req.user!.id,
    body(req).reason
  );
  res.json({ success: true, message: "Review removed", data });
});
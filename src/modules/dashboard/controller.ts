import { Request, RequestHandler, Response } from "express";
import {
  getAdminStatsService,
  getBuyerStatsService,
  getSellerStatsService,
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

export const buyerStats = handle(async (req, res) => {
  res.json({ success: true, data: await getBuyerStatsService(req.user!.id) });
});

export const sellerStats = handle(async (req, res) => {
  res.json({ success: true, data: await getSellerStatsService(req.user!.id) });
});

export const adminStats = handle(async (_req, res) => {
  res.json({ success: true, data: await getAdminStatsService() });
});
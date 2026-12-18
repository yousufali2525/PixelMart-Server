import { Request, RequestHandler, Response } from "express";
import {
  createCouponService,
  disableCouponService,
  listCouponsService,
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

const body = (req: Request): Record<string, unknown> =>
  (req.body ?? {}) as Record<string, unknown>;

export const createCoupon = handle(async (req, res) => {
  const data = await createCouponService(req.user!.id, body(req));
  res.status(201).json({ success: true, message: "Coupon created", data });
});

export const listCoupons = handle(async (req, res) => {
  const data = await listCouponsService(req.query as Record<string, unknown>);
  res.json({ success: true, data });
});

export const disableCoupon = handle(async (req, res) => {
  const data = await disableCouponService(req.user!.id, String(req.params.code));
  res.json({ success: true, message: "Coupon disabled", data });
});

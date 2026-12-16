import { Request, RequestHandler, Response } from "express";
import {
  approveApplicationService,
  getApplicationService,
  getMyApplicationService,
  getPublicSellerProfileService,
  getSellerEarningsService,
  listApplicationsService,
  listSellerSalesService,
  rejectApplicationService,
  submitApplicationService,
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

const paramId = (req: Request): string => String(req.params.id);

export const submitApplication = handle(async (req, res) => {
  const data = await submitApplicationService(req.user!.id, body(req));
  res.status(201).json({
    success: true,
    message: "Seller application submitted",
    data,
  });
});

export const getMyApplication = handle(async (req, res) => {
  const data = await getMyApplicationService(req.user!.id);
  res.json({ success: true, data });
});

export const listApplications = handle(async (req, res) => {
  const data = await listApplicationsService(req.query as Record<string, unknown>);
  res.json({ success: true, data });
});

export const getApplication = handle(async (req, res) => {
  const data = await getApplicationService(paramId(req));
  res.json({ success: true, data });
});

export const approveApplication = handle(async (req, res) => {
  const data = await approveApplicationService(paramId(req), req.user!.id);
  res.json({ success: true, message: "Application approved, user is now a seller", data });
});

export const rejectApplication = handle(async (req, res) => {
  const data = await rejectApplicationService(
    paramId(req),
    req.user!.id,
    body(req).reason
  );
  res.json({ success: true, message: "Application rejected", data });
});

export const getPublicSellerProfile = handle(async (req, res) => {
  const data = await getPublicSellerProfileService(String(req.params.id));
  res.json({ success: true, data });
});

export const listSellerSales = handle(async (req, res) => {
  const data = await listSellerSalesService(
    req.user!.id,
    req.query as Record<string, unknown>
  );
  res.json({ success: true, data });
});

export const getSellerEarnings = handle(async (req, res) => {
  const data = await getSellerEarningsService(req.user!.id);
  res.json({ success: true, data });
});
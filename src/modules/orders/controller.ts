import { Request, RequestHandler, Response } from "express";
import {
  cancelOrderService,
  checkoutService,
  getAdminOrderService,
  getDownloadService,
  getMyOrderService,
  handleStripeWebhookService,
  listAdminOrdersService,
  listAdminPaymentsService,
  listDownloadsService,
  listMyOrdersService,
  verifyPaymentService,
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

export const checkout = handle(async (req, res) => {
  const data = await checkoutService(
    req.user!.id,
    body(req).productIds,
    body(req).couponCode ?? body(req).coupon
  );
  res.status(201).json({ success: true, data });
});

export const verifyPayment = handle(async (req, res) => {
  const data = await verifyPaymentService(req.user!.id, req.query.session_id);
  res.json({ success: true, data });
});

export const cancelOrder = handle(async (req, res) => {
  const data = await cancelOrderService(req.user!.id, paramId(req));
  res.json({ success: true, message: "Order cancelled", data });
});

export const listMyOrders = handle(async (req, res) => {
  const data = await listMyOrdersService(req.user!.id, req.query as Record<string, unknown>);
  res.json({ success: true, data });
});

export const getMyOrder = handle(async (req, res) => {
  const data = await getMyOrderService(req.user!.id, paramId(req));
  res.json({ success: true, data });
});

export const listDownloads = handle(async (req, res) => {
  const data = await listDownloadsService(req.user!.id);
  res.json({ success: true, data });
});

export const downloadProduct = handle(async (req, res) => {
  const { filePath, fileName } = await getDownloadService(
    req.user!.id,
    String(req.params.productId)
  );

  await new Promise<void>((resolve, reject) => {
    res.download(filePath, fileName, (error) => (error ? reject(error) : resolve()));
  });
});

export const stripeWebhook = handle(async (req, res) => {
  const signature = req.headers["stripe-signature"];
  const data = await handleStripeWebhookService(
    req.body as Buffer,
    typeof signature === "string" ? signature : undefined
  );
  res.json(data);
});

export const adminListOrders = handle(async (req, res) => {
  const data = await listAdminOrdersService(req.query as Record<string, unknown>);
  res.json({ success: true, data });
});

export const adminGetOrder = handle(async (req, res) => {
  const data = await getAdminOrderService(paramId(req));
  res.json({ success: true, data });
});

export const adminListPayments = handle(async (req, res) => {
  const data = await listAdminPaymentsService(req.query as Record<string, unknown>);
  res.json({ success: true, data });
});
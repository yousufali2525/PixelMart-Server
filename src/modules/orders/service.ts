import {
  downloadStoredFileToTemp,
  isStoredFileAvailable,
} from "../products/storage";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Document, Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db";
import {
  calculateCouponDiscount,
  claimCoupon,
  releaseCoupon,
  validateCouponForCheckout,
} from "../coupons/service";

type StripeLike = any;

const StripeSDK: any = require("stripe");

const COMMISSION_RATE = 0.1;
const CURRENCY = "usd";
const MAX_CART_ITEMS = 10;
const ORDER_STATUSES = ["pending", "completed", "failed", "cancelled"];
const PAYMENT_STATUSES = ["pending", "paid", "failed", "cancelled"];

let stripeClient: StripeLike;

const getStripe = (): StripeLike => {
  if (!stripeClient) {
    stripeClient = new StripeSDK(process.env.STRIPE_SECRET_KEY as string);
  }
  return stripeClient;
};

const createServiceError = (message: string, statusCode: number) =>
  Object.assign(new Error(message), { statusCode });

const ordersCollection = () => getDB().collection<Document>("orders");
const productsCollection = () => getDB().collection<Document>("products");
const usersCollection = () => getDB().collection<Document>("users");

const isId = (value: string): boolean => /^[a-f0-9]{24}$/i.test(value);

const round2 = (value: number): number => Math.round(value * 100) / 100;

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toNumber = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const getPaging = (query: Record<string, unknown>) => {
  const page = Math.max(1, Math.floor(toNumber(query.page) ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(toNumber(query.limit) ?? 10)));
  return { page, limit, skip: (page - 1) * limit };
};

const buildPagination = (total: number, page: number, limit: number) => ({
  total,
  page,
  limit,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

const uploadRoot = (): string =>
  path.resolve(process.cwd(), process.env.UPLOAD_DIR || "uploads", "products");

const localStoredFilePath = (storageKey: string): string | null => {
  if (!storageKey) return null;
  const root = uploadRoot();
  const localPath = path.resolve(root, storageKey);
  if (!localPath.startsWith(root + path.sep)) return null;
  try {
    const stat = fs.statSync(localPath);
    return stat.isFile() && stat.size > 0 ? localPath : null;
  } catch {
    return null;
  }
};

const generateOrderId = (): string =>
  `PM-${Date.now().toString(36).toUpperCase()}-${randomBytes(2)
    .toString("hex")
    .toUpperCase()}`;

const sanitizeOrder = (order: Document): Record<string, unknown> => {
  const copy: Record<string, unknown> = { ...order, id: String(order._id) };
  delete copy._id;

  if (order.payment && typeof order.payment === "object") {
    const payment: Record<string, unknown> = { ...order.payment };
    delete payment.sessionId;
    copy.payment = payment;
  }

  copy.items = ((order.items ?? []) as Document[]).map((item) => ({
    ...item,
    productId: String(item.productId),
  }));

  return copy;
};

const findUserById = async (id: string): Promise<Document | null> => {
  const users = usersCollection();
  const byString = await users.findOne({ _id: id } as unknown as Filter<Document>);
  if (byString) return byString;
  if (isId(id)) {
    return users.findOne({ _id: new ObjectId(id) } as Filter<Document>);
  }
  return null;
};

const loadOrder = async (id: string): Promise<Document> => {
  if (!isId(id)) {
    throw createServiceError("Invalid order ID", 400);
  }
  const order = await ordersCollection().findOne({ _id: new ObjectId(id) });
  if (!order) {
    throw createServiceError("Order not found", 404);
  }
  return order;
};

const loadBuyerOrder = async (buyerId: string, id: string): Promise<Document> => {
  const order = await loadOrder(id);
  if (order.buyerId !== buyerId) {
    throw createServiceError("You can only access your own orders", 403);
  }
  return order;
};

export const checkoutService = async (
  buyerId: string,
  productIds: unknown,
  couponInput: unknown = undefined
) => {
  const ids = Array.from(
    new Set(
      (Array.isArray(productIds) ? productIds : [])
        .map((item) => text(item))
        .filter((item) => isId(item))
    )
  );

  if (ids.length === 0) {
    throw createServiceError("Select at least one product to purchase", 400);
  }
  if (ids.length > MAX_CART_ITEMS) {
    throw createServiceError(`You can purchase up to ${MAX_CART_ITEMS} products at once`, 400);
  }

  const objectIds = ids.map((id) => new ObjectId(id));
  const products = await productsCollection()
    .find({ _id: { $in: objectIds }, status: "approved" })
    .toArray();

  if (products.length !== ids.length) {
    throw createServiceError("One or more products are not available", 400);
  }

  if (products.some((product) => product.sellerId === buyerId)) {
    throw createServiceError("You cannot purchase your own product", 400);
  }

  const alreadyPurchased = await ordersCollection().findOne({
    buyerId,
    "payment.status": "paid",
    "items.productId": { $in: objectIds },
  });
  if (alreadyPurchased) {
    throw createServiceError("You have already purchased one of these products", 400);
  }

  const buyer = await findUserById(buyerId);
  if (!buyer) {
    throw createServiceError("User not found", 404);
  }

  const couponCode = text(couponInput);
  const coupon = couponCode
    ? await validateCouponForCheckout(couponCode, buyerId)
    : null;

  const items = products.map((product) => {
    const price = Number(product.price);
    const finalPrice =
      product.discountPrice !== null && product.discountPrice !== undefined
        ? Number(product.discountPrice)
        : price;
    const commission = round2(finalPrice * COMMISSION_RATE);

    return {
      productId: product._id as ObjectId,
      name: String(product.name),
      thumbnail: String(product.thumbnail ?? ""),
      sellerId: String(product.sellerId),
      sellerName: String(product.sellerName ?? ""),
      price,
      finalPrice,
      commission,
      sellerEarning: round2(finalPrice - commission),
      quantity: 1,
    };
  });

  const subtotal = round2(items.reduce((sum, item) => sum + item.price, 0));
  const itemsTotal = round2(items.reduce((sum, item) => sum + item.finalPrice, 0));
  const couponDiscount = coupon ? calculateCouponDiscount(coupon, itemsTotal) : 0;

  if (couponDiscount > 0) {
    let remaining = couponDiscount;
    items.forEach((item, index) => {
      const share = index === items.length - 1
        ? remaining
        : round2((couponDiscount * item.finalPrice) / itemsTotal);
      remaining = round2(remaining - share);
      item.finalPrice = round2(item.finalPrice - share);
      item.commission = round2(item.finalPrice * COMMISSION_RATE);
      item.sellerEarning = round2(item.finalPrice - item.commission);
    });
  }

  const total = round2(items.reduce((sum, item) => sum + item.finalPrice, 0));
  const now = new Date();

  const order: Document = {
    orderId: generateOrderId(),
    buyerId,
    buyerName: String(buyer.name ?? ""),
    buyerEmail: String(buyer.email ?? ""),
    items,
    subtotal,
    discount: round2(subtotal - itemsTotal),
    couponDiscount,
    coupon: coupon
      ? {
          code: coupon.code,
          type: coupon.type,
          value: Number(coupon.value),
          discount: couponDiscount,
        }
      : null,
    total,
    currency: CURRENCY,
    orderStatus: "pending",
    payment: {
      gateway: "stripe",
      status: "pending",
      sessionId: "",
      transactionId: "",
      amount: total,
      validatedAt: null,
    },
    createdAt: now,
    updatedAt: now,
  };

  const inserted = await ordersCollection().insertOne(order);
  const mongoId = String(inserted.insertedId);
  const clientUrl = process.env.CLIENT_URL as string;

  if (couponCode) {
    try {
      await claimCoupon(couponCode, buyerId);
    } catch (error) {
      await ordersCollection().updateOne(
        { _id: inserted.insertedId },
        {
          $set: {
            orderStatus: "failed",
            "payment.status": "failed",
            updatedAt: new Date(),
          },
        }
      );
      throw error;
    }
  }

  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "payment",
      customer_email: order.buyerEmail || undefined,
      client_reference_id: mongoId,
      metadata: { orderId: mongoId, buyerId },
      payment_intent_data: {
        metadata: { orderId: mongoId, buyerId },
      },
      line_items: items.map((item) => ({
        quantity: 1,
        price_data: {
          currency: CURRENCY,
          unit_amount: Math.round(item.finalPrice * 100),
          product_data: {
            name: item.name,
            images: item.thumbnail.startsWith("https://") ? [item.thumbnail] : undefined,
          },
        },
      })),
      success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/payment/cancelled?order_id=${mongoId}`,
    });

    await ordersCollection().updateOne(
      { _id: inserted.insertedId },
      { $set: { "payment.sessionId": session.id, updatedAt: new Date() } }
    );

    return { orderId: mongoId, sessionId: session.id, url: session.url };
  } catch (error) {
    await ordersCollection().updateOne(
      { _id: inserted.insertedId },
      {
        $set: {
          orderStatus: "failed",
          "payment.status": "failed",
          updatedAt: new Date(),
        },
      }
    );
    if (couponCode) {
      await releaseCoupon(couponCode, buyerId);
    }
    throw createServiceError("Could not start the payment, please try again", 502);
  }
};

const markOrderPaid = async (session: any): Promise<Document> => {
  const orderId = text(session.metadata?.orderId);
  const order = await loadOrder(orderId);

  if (order.payment?.status === "paid") return order;
  if (session.payment_status !== "paid") return order;

  if (Math.round(Number(order.total) * 100) !== session.amount_total) {
    throw createServiceError("Payment amount does not match the order", 400);
  }

  const transactionId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? session.id;

  const now = new Date();
  const result = await ordersCollection().updateOne(
    { _id: order._id, "payment.status": { $ne: "paid" } },
    {
      $set: {
        orderStatus: "completed",
        "payment.status": "paid",
        "payment.transactionId": transactionId,
        "payment.amount": Number(order.total),
        "payment.gatewayStatus": session.payment_status,
        "payment.validatedAt": now,
        updatedAt: now,
      },
    }
  );

  if (result.modifiedCount === 1) {
    for (const item of order.items as Document[]) {
      await productsCollection().updateOne(
        { _id: item.productId },
        { $inc: { totalSales: Number(item.quantity ?? 1) } }
      );
    }
  }

  return loadOrder(orderId);
};

const markPaymentFailed = async (paymentIntent: any): Promise<void> => {
  const orderId = text(paymentIntent.metadata?.orderId);
  if (!isId(orderId)) return;

  await ordersCollection().updateOne(
    { _id: new ObjectId(orderId), "payment.status": "pending" },
    {
      $set: {
        orderStatus: "failed",
        "payment.status": "failed",
        updatedAt: new Date(),
      },
    }
  );
};

const markOrderFailed = async (session: any): Promise<void> => {
  const orderId = text(session.metadata?.orderId);
  if (!isId(orderId)) return;

  const result = await ordersCollection().updateOne(
    {
      _id: new ObjectId(orderId),
      "payment.status": { $in: ["pending", "failed"] },
      couponReleased: { $ne: true },
    },
    {
      $set: {
        orderStatus: "failed",
        "payment.status": "failed",
        updatedAt: new Date(),
        couponReleased: true,
      },
    }
  );

  if (result.modifiedCount === 1) {
    const order = await ordersCollection().findOne({ _id: new ObjectId(orderId) });
    if (order?.coupon?.code) {
      await releaseCoupon(String(order.coupon.code), String(order.buyerId));
    }
  }
};

export const verifyPaymentService = async (buyerId: string, sessionId: unknown) => {
  const id = text(sessionId);
  if (!id.startsWith("cs_")) {
    throw createServiceError("Invalid payment session", 400);
  }

  let session: any;
  try {
    session = await getStripe().checkout.sessions.retrieve(id);
  } catch {
    throw createServiceError("Payment session not found", 404);
  }

  const orderId = text(session.metadata?.orderId);
  const order = await loadBuyerOrder(buyerId, orderId);

  if (order.payment?.sessionId !== session.id) {
    throw createServiceError("Payment session does not match this order", 400);
  }

  if (session.payment_status === "paid") {
    return sanitizeOrder(await markOrderPaid(session));
  }

  if (session.status === "expired") {
    await markOrderFailed(session);
  }

  return sanitizeOrder(await loadOrder(orderId));
};

export const cancelOrderService = async (buyerId: string, id: string) => {
  const order = await loadBuyerOrder(buyerId, id);

  if (order.payment?.status === "paid") {
    throw createServiceError("A paid order cannot be cancelled", 400);
  }

  if (order.payment?.status === "pending") {
    const result = await ordersCollection().updateOne(
      { _id: order._id, "payment.status": "pending" },
      {
        $set: {
          orderStatus: "cancelled",
          "payment.status": "cancelled",
          updatedAt: new Date(),
        },
      }
    );
    if (result.modifiedCount === 1 && order.coupon?.code) {
      await releaseCoupon(String(order.coupon.code), buyerId);
    }
  }

  return sanitizeOrder(await loadOrder(id));
};

export const handleStripeWebhookService = async (
  rawBody: Buffer,
  signature: string | undefined
) => {
  if (!signature) {
    throw createServiceError("Missing Stripe signature", 400);
  }

  let event: any;
  try {
    event = getStripe().webhooks.constructEvent(
      rawBody,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET as string
    );
  } catch {
    throw createServiceError("Invalid webhook signature", 400);
  }

  const session = event.data.object as any;

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    await markOrderPaid(session);
  } else if (event.type === "payment_intent.payment_failed") {
    await markPaymentFailed(session);
  } else if (
    event.type === "checkout.session.expired" ||
    event.type === "checkout.session.async_payment_failed"
  ) {
    await markOrderFailed(session);
  }

  return { received: true };
};

export const listMyOrdersService = async (
  buyerId: string,
  query: Record<string, unknown>
) => {
  const { page, limit, skip } = getPaging(query);

  const filter: Filter<Document> = { buyerId };
  const status = text(query.status);
  if (PAYMENT_STATUSES.includes(status)) {
    filter["payment.status"] = status;
  }

  const collection = ordersCollection();
  const [items, total] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
  ]);

  return {
    orders: items.map(sanitizeOrder),
    pagination: buildPagination(total, page, limit),
  };
};

export const getMyOrderService = async (buyerId: string, id: string) => {
  return sanitizeOrder(await loadBuyerOrder(buyerId, id));
};

export const listDownloadsService = async (buyerId: string) => {
  const rows = await ordersCollection()
    .aggregate([
      { $match: { buyerId, "payment.status": "paid" } },
      { $unwind: "$items" },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: "$items.productId",
          name: { $first: "$items.name" },
          thumbnail: { $first: "$items.thumbnail" },
          orderId: { $first: "$orderId" },
          purchasedAt: { $first: "$createdAt" },
        },
      },
      {
        $lookup: {
          from: "products",
          localField: "_id",
          foreignField: "_id",
          as: "product",
        },
      },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      { $sort: { purchasedAt: -1 } },
      {
        $project: {
          _id: 0,
          productId: { $toString: "$_id" },
          name: 1,
          thumbnail: 1,
          orderId: 1,
          purchasedAt: 1,
          fileType: "$product.fileType",
          fileSize: "$product.fileSize",
          updatedAt: "$product.updatedAt",
          storageKey: "$product.storageKey",
        },
      },
    ])
    .toArray();

  return Promise.all(
    rows.map(async (row) => {
      const { storageKey, ...rest } = row as Document;
      const key = typeof storageKey === "string" ? storageKey : "";
      const available = key
        ? (await isStoredFileAvailable(key)) || Boolean(localStoredFilePath(key))
        : false;
      return { ...rest, available };
    })
  );
};

export const getDownloadService = async (buyerId: string, productId: string) => {
  if (!isId(productId)) {
    throw createServiceError("Invalid product ID", 400);
  }

  const purchased = await ordersCollection().findOne({
    buyerId,
    "payment.status": "paid",
    "items.productId": new ObjectId(productId),
  });
  if (!purchased) {
    throw createServiceError("You have not purchased this product", 403);
  }

  const product = await productsCollection().findOne({ _id: new ObjectId(productId) });
  if (!product || !product.storageKey) {
    throw createServiceError("Product file is not available", 404);
  }

  const storageKey = String(product.storageKey);
  let filePath = await downloadStoredFileToTemp(storageKey);
  if (!filePath) {
    filePath = localStoredFilePath(storageKey);
  }
  if (!filePath) {
    throw createServiceError("Product file is not available", 404);
  }

  const extension = path.extname(filePath);
  const rawName = String(product.originalFileName || product.name || "download");
  const baseName = path.basename(rawName).replace(/[^\w.\-() ]+/g, "_").trim() || "download";
  const fileName = path.extname(baseName) ? baseName : `${baseName}${extension}`;

  return { filePath, fileName };
};

export const listAdminOrdersService = async (query: Record<string, unknown>) => {
  const { page, limit, skip } = getPaging(query);
  const filter: Filter<Document> = {};

  const status = text(query.status);
  if (ORDER_STATUSES.includes(status)) filter.orderStatus = status;

  const search = text(query.search ?? query.q);
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ orderId: regex }, { buyerEmail: regex }, { buyerName: regex }];
  }

  const collection = ordersCollection();
  const [items, total, counts] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
    collection.aggregate([{ $group: { _id: "$orderStatus", count: { $sum: 1 } } }]).toArray(),
  ]);

  const statusCounts: Record<string, number> = {};
  for (const item of counts) {
    statusCounts[String(item._id)] = Number(item.count);
  }

  return {
    orders: items.map(sanitizeOrder),
    pagination: buildPagination(total, page, limit),
    statusCounts,
  };
};

export const getAdminOrderService = async (id: string) => {
  return sanitizeOrder(await loadOrder(id));
};

export const listAdminPaymentsService = async (query: Record<string, unknown>) => {
  const { page, limit, skip } = getPaging(query);
  const filter: Filter<Document> = {};

  const status = text(query.status);
  if (PAYMENT_STATUSES.includes(status)) filter["payment.status"] = status;

  const search = text(query.search ?? query.q);
  if (search) {
    filter["payment.transactionId"] = new RegExp(escapeRegex(search), "i");
  }

  const collection = ordersCollection();
  const [items, total, counts] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
    collection.aggregate([{ $group: { _id: "$payment.status", count: { $sum: 1 } } }]).toArray(),
  ]);

  const statusCounts: Record<string, number> = {};
  for (const item of counts) {
    statusCounts[String(item._id)] = Number(item.count);
  }

  return {
    payments: items.map((order) => ({
      orderMongoId: String(order._id),
      orderId: order.orderId,
      transactionId: order.payment?.transactionId ?? "",
      buyerName: order.buyerName,
      buyerEmail: order.buyerEmail,
      gateway: order.payment?.gateway ?? "stripe",
      amount: order.payment?.amount ?? order.total,
      currency: order.currency,
      status: order.payment?.status ?? "pending",
      gatewayStatus: order.payment?.gatewayStatus ?? "",
      validatedAt: order.payment?.validatedAt ?? null,
      createdAt: order.createdAt,
    })),
    pagination: buildPagination(total, page, limit),
    statusCounts,
  };
};

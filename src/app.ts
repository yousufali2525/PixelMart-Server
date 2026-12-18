import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Application } from "express";
import { toNodeHandler } from "better-auth/node";
import { getAuth } from "./config/auth";
import couponRoutes from "./modules/coupons/route";
import { errorHandler } from "./middlewares/errorHandler";
import { notFoundHandler } from "./middlewares/notFound";
import aiRoutes from "./modules/ai/route";
import categoryRoutes from "./modules/categories/route";
import dashboardRoutes from "./modules/dashboard/route";
import healthRoutes from "./modules/health/route";
import { stripeWebhook } from "./modules/orders/controller";
import orderRoutes from "./modules/orders/route";
import productRoutes from "./modules/products/route";
import reviewRoutes from "./modules/reviews/route";
import sellerRoutes from "./modules/sellers/route";
import userRoutes from "./modules/users/route";
import wishlistRoutes from "./modules/wishlist/route";

export const createApp = (): Application => {
  const clientUrl = process.env.CLIENT_URL;
  if (!clientUrl) {
    throw new Error("CLIENT_URL is not set");
  }

  const app = express();

  app.set("trust proxy", 1);

  app.use(
    cors({
      origin: clientUrl,
      credentials: true,
    })
  );
  app.all("/api/auth/*splat", toNodeHandler(getAuth()));
  app.post(
    "/api/orders/webhook",
    express.raw({ type: "application/json" }),
    stripeWebhook
  );
  app.use(express.json());
  app.use(cookieParser());

  app.use("/api/health", healthRoutes);
  app.use("/api/coupons", couponRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/wishlist", wishlistRoutes);
  app.use("/api/categories", categoryRoutes);
  app.use("/api/products", productRoutes);
  app.use("/api/sellers", sellerRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/reviews", reviewRoutes);
  app.use("/api/dashboard", dashboardRoutes);
  app.use("/api/ai", aiRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
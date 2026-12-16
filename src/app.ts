import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Application } from "express";
import { toNodeHandler } from "better-auth/node";
import { getAuth } from "./config/auth";
import { errorHandler } from "./middlewares/errorHandler";
import { notFoundHandler } from "./middlewares/notFound";
import categoryRoutes from "./modules/categories/route";
import healthRoutes from "./modules/health/route";
import productRoutes from "./modules/products/route";
import userRoutes from "./modules/users/route";

export const createApp = (): Application => {
  const clientUrl = process.env.CLIENT_URL;
  if (!clientUrl) {
    throw new Error("CLIENT_URL is not set");
  }

  const app = express();

  app.use(
    cors({
      origin: clientUrl,
      credentials: true,
    })
  );
  app.all("/api/auth/*splat", toNodeHandler(getAuth()));
  app.use(express.json());
  app.use(cookieParser());

  app.use("/api/health", healthRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/categories", categoryRoutes);
  app.use("/api/products", productRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
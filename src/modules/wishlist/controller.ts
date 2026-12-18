import { Request, RequestHandler, Response } from "express";
import {
  addToWishlistService,
  listWishlistService,
  removeFromWishlistService,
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

export const listWishlist = handle(async (req, res) => {
  const data = await listWishlistService(req.user!.id);
  res.json({ success: true, data });
});

export const addToWishlist = handle(async (req, res) => {
  const data = await addToWishlistService(req.user!.id, String(req.params.productId));
  res.json({ success: true, message: "Product added to wishlist", data });
});

export const removeFromWishlist = handle(async (req, res) => {
  const data = await removeFromWishlistService(req.user!.id, String(req.params.productId));
  res.json({ success: true, message: "Product removed from wishlist", data });
});

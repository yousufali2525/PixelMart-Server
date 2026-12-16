import { RequestHandler } from "express";
import { recommendProductsService } from "./service";

export const recommend: RequestHandler = async (req, res, next) => {
  try {
    const data = await recommendProductsService(req.body?.query);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
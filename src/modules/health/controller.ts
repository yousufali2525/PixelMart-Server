import { Request, Response } from "express";
import { getHealthStatus } from "./service";

export const getHealth = async (_req: Request, res: Response): Promise<void> => {
  const data = await getHealthStatus();
  const ok = data.status === "ok";
  res.status(ok ? 200 : 503).json({
    success: ok,
    data,
  });
};

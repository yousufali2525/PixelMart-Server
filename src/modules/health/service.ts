import { getDB } from "../../config/db";

export type HealthStatus = {
  status: "ok" | "degraded";
  uptime: number;
  timestamp: string;
  database: "connected" | "disconnected";
};

export const getHealthStatus = async (): Promise<HealthStatus> => {
  let database: "connected" | "disconnected" = "disconnected";

  try {
    await getDB().command({ ping: 1 });
    database = "connected";
  } catch {
    database = "disconnected";
  }

  return {
    status: database === "connected" ? "ok" : "degraded",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    database,
  };
};

import "dotenv/config";
import dns from "node:dns";
import { createApp } from "./app";
import { connectDB } from "./config/db";
import { createIndexes } from "./config/createIndexes";
import { validateEnv } from "./config/env";
import { seedAdmin } from "./config/seedAdmin";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

const start = async (): Promise<void> => {
  validateEnv();

  const port = Number(process.env.PORT);
  if (!Number.isFinite(port) || port <= 0) {
    throw new Error("PORT must be a valid number");
  }

  const db = await connectDB();
  console.log("MongoDB connected");

  await createIndexes(db);
  console.log("Indexes ready");

  await seedAdmin(db);

  const app = createApp();

  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
};

start().catch((err) => {
  const message = err instanceof Error ? err.message : "Unknown startup error";
  console.error("Failed to start server:", message);
  process.exit(1);
});
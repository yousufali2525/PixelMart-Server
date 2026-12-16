import "dotenv/config";
import { createApp } from "./app";
import { connectDB } from "./config/db";
import { createIndexes } from "./config/createIndexes";

const PORT = Number(process.env.PORT) || 5000;

const start = async (): Promise<void> => {
  const db = await connectDB();
  await createIndexes(db);

  const app = createApp();

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});

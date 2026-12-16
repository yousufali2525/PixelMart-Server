import { Db, MongoClient } from "mongodb";

let db: Db | undefined;
let client: MongoClient | undefined;

export const connectDB = async (): Promise<Db> => {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.DB_NAME;
  if (!uri) {
    throw new Error("MONGODB_URI is not set");
  }
  if (!dbName) {
    throw new Error("DB_NAME is not set");
  }

  if (db) return db;

  client = new MongoClient(uri);
  await client.connect();
  db = client.db(dbName);
  return db;
};

export const getDB = (): Db => {
  if (!db) {
    throw new Error("Database not connected");
  }
  return db;
};

export const getClient = (): MongoClient => {
  if (!client) {
    throw new Error("Database client not connected");
  }
  return client;
};

export const disconnectDB = async (): Promise<void> => {
  if (client) {
    await client.close();
    client = undefined;
    db = undefined;
  }
};

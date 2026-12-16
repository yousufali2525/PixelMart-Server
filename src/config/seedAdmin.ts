import { Db } from "mongodb";
import { getAuth } from "./auth";
import { validateEnv } from "./env";

export const seedAdmin = async (db: Db): Promise<void> => {
  validateEnv();

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;

  const users = db.collection("users");
  const existing = await users.findOne({ email });
  if (existing) return;

  await getAuth().api.signUpEmail({
    body: {
      name: "Admin",
      email,
      password,
    },
  });

  const created = await users.findOne({ email });
  if (created) {
    await users.updateOne(
      { _id: created._id },
      { $set: { role: "admin", status: "active" } }
    );
  }
};

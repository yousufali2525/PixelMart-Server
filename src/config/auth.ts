import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { bearer, jwt } from "better-auth/plugins";
import { getClient, getDB } from "./db";

export type AuthInstance = ReturnType<typeof betterAuth>;

let cachedAuth: AuthInstance | undefined;

export const getAuth = (): AuthInstance => {
  if (cachedAuth) return cachedAuth;

  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  if (!baseURL) throw new Error("BETTER_AUTH_URL is not set");

  const instance = betterAuth({
    secret,
    baseURL,
    database: mongodbAdapter(getDB(), { client: getClient() }),
    user: {
      modelName: "users",
      additionalFields: {
        role: {
          type: ["admin", "seller", "buyer"],
          required: false,
          input: false,
        },
        isBlocked: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    session: {
      modelName: "sessions",
    },
    plugins: [bearer(), jwt()],
    advanced: {
      database: {
        validateSchema: false,
      },
    },
  }) as unknown as AuthInstance;

  cachedAuth = instance;
  return instance;
};

export const auth = new Proxy({} as AuthInstance, {
  get(_target, property) {
    const instance = getAuth();
    const value = Reflect.get(instance, property);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

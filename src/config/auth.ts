import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { bearer, jwt } from "better-auth/plugins";
import { getClient, getDB } from "./db";

const createAuthInstance = () => {
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  const clientURL = process.env.CLIENT_URL;
  const googleClientId = process.env.GOOGLE_CLIENT_ID;
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  if (!baseURL) throw new Error("BETTER_AUTH_URL is not set");
  if (!clientURL) throw new Error("CLIENT_URL is not set");
  if (!googleClientId) throw new Error("GOOGLE_CLIENT_ID is not set");
  if (!googleClientSecret) throw new Error("GOOGLE_CLIENT_SECRET is not set");

  return betterAuth({
    secret,
    baseURL,

    trustedOrigins: [clientURL],

    database: mongodbAdapter(getDB(), {
      client: getClient(),
    }),

    emailAndPassword: {
      enabled: true,
    },

    socialProviders: {
      google: {
        clientId: googleClientId,
        clientSecret: googleClientSecret,
      },
    },

    user: {
      modelName: "users",
      additionalFields: {
        role: {
          type: ["admin", "seller", "buyer"],
          required: false,
          defaultValue: "buyer",
          input: false,
        },
        status: {
          type: "string",
          required: false,
          defaultValue: "active",
          input: false,
        },
      },
    },

    session: {
      modelName: "sessions",
    },

    plugins: [bearer(), jwt()],

    advanced: {
      defaultCookieAttributes: {
        sameSite: "none",
        secure: true,
      },
      database: {
        validateSchema: false,
      },
    },
  });
};

export type AuthInstance = ReturnType<typeof createAuthInstance>;

let cachedAuth: AuthInstance | undefined;

export const getAuth = (): AuthInstance => {
  if (cachedAuth) return cachedAuth;

  cachedAuth = createAuthInstance();
  return cachedAuth;
};

export const auth = new Proxy({} as AuthInstance, {
  get(_target, property) {
    const instance = getAuth();
    const value = Reflect.get(instance, property);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
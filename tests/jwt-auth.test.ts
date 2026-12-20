import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Document } from "mongodb";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { bearer, jwt } from "better-auth/plugins";
import type { AuthInstance } from "../src/config/auth";
import {
  createAuthMiddleware,
  getSessionUserId,
  verifyJwtToken,
  type AuthenticatedUser,
} from "../src/middlewares/auth";

type TestUserRecord = {
  id: string;
  email: string;
  role: string;
  status: string;
  [key: string]: unknown;
};

type TestAuthUser = {
  id: string;
  email: string;
  cookie: string;
  token: string;
};

type InvokeResult = {
  nextCalled: boolean;
  statusCode?: number;
  body?: unknown;
  user?: AuthenticatedUser;
};

const BASE_URL = "http://localhost:5000";
const SECRET = "jwt-auth-middleware-test-secret-at-least-32-characters";

const memoryDb = {
  users: [] as TestUserRecord[],
  sessions: [] as Record<string, unknown>[],
  accounts: [] as Record<string, unknown>[],
  verifications: [] as Record<string, unknown>[],
  jwks: [] as Record<string, unknown>[],
};

const testAuth = betterAuth({
  secret: SECRET,
  baseURL: BASE_URL,
  database: memoryAdapter(memoryDb),
  emailAndPassword: { enabled: true },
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
    database: {
      validateSchema: false,
    },
  },
});

const authForMiddleware = testAuth as unknown as AuthInstance;

const createTestUser = async (
  email: string,
  role: "admin" | "seller" | "buyer",
  status: "active" | "blocked" = "active"
): Promise<TestAuthUser> => {
  const signup = await testAuth.api.signUpEmail({
    body: {
      name: email.split("@")[0],
      email,
      password: "password123",
    },
    returnHeaders: true,
  });

  const createdUser = signup.response.user as { id: string };
  const record = memoryDb.users.find((user) => user.id === createdUser.id);
  assert.ok(record, "test user should exist in the memory database");
  record.role = role;
  record.status = status;

  const cookie = signup.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

  const tokenResponse = await testAuth.api.getToken({
    headers: new Headers({ cookie }),
  });

  return {
    id: createdUser.id,
    email,
    cookie,
    token: tokenResponse.token,
  };
};

const makeRequest = (headers: Record<string, string> = {}): Request =>
  ({ headers } as unknown as Request);

const invokeMiddleware = async (
  handler: RequestHandler,
  request: Request
): Promise<InvokeResult> => {
  let statusCode: number | undefined;
  let body: unknown;
  let nextCalled = false;

  const response = {
    locals: {},
    headersSent: false,
    status(code: number) {
      statusCode = code;
      return response;
    },
    json(payload: unknown) {
      body = payload;
      response.headersSent = true;
      return response;
    },
  } as unknown as Response;

  const next = ((error?: unknown) => {
    if (error) throw error;
    nextCalled = true;
  }) as NextFunction;

  await handler(request, response, next);

  return {
    nextCalled,
    statusCode,
    body,
    user: request.user,
  };
};

describe("Better Auth JWT middleware authentication", () => {
  let middleware: ReturnType<typeof createAuthMiddleware>;
  let adminUser: TestAuthUser;
  let sellerUser: TestAuthUser;
  let buyerUser: TestAuthUser;
  let blockedUser: TestAuthUser;
  let missingUserToken: string;

  before(async () => {
    adminUser = await createTestUser("admin@example.com", "admin");
    sellerUser = await createTestUser("seller@example.com", "seller");
    buyerUser = await createTestUser("buyer@example.com", "buyer");
    blockedUser = await createTestUser("blocked@example.com", "buyer", "blocked");

    const ghostToken = await testAuth.api.signJWT({
      body: {
        payload: { sub: "missing-user-id" },
      },
    });
    missingUserToken = ghostToken.token;

    middleware = createAuthMiddleware({
      getSessionUserId: (req) => getSessionUserId(req, authForMiddleware),
      verifyJwt: (token) => verifyJwtToken(token, authForMiddleware),
      findUser: async (userId) => {
        const user = memoryDb.users.find((item) => String(item.id) === userId);
        return (user as unknown as Document | undefined) ?? null;
      },
    });
  });

  test("accepts a valid Bearer JWT", async () => {
    const result = await invokeMiddleware(
      middleware.verifyToken,
      makeRequest({ authorization: `Bearer ${buyerUser.token}` })
    );

    assert.equal(result.nextCalled, true);
    assert.equal(result.statusCode, undefined);
    assert.deepEqual(result.user, {
      id: buyerUser.id,
      role: "buyer",
      status: "active",
    });
  });

  test("keeps session cookie authentication working", async () => {
    const result = await invokeMiddleware(
      middleware.verifyToken,
      makeRequest({ cookie: buyerUser.cookie })
    );

    assert.equal(result.nextCalled, true);
    assert.equal(result.statusCode, undefined);
    assert.equal(result.user?.id, buyerUser.id);
    assert.equal(result.user?.role, "buyer");
  });

  test("rejects a tampered JWT", async () => {
    const [header, payload, signature] = buyerUser.token.split(".");
    const tamperedSignature = `${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
    const tamperedToken = `${header}.${payload}.${tamperedSignature}`;

    const result = await invokeMiddleware(
      middleware.verifyToken,
      makeRequest({ authorization: `Bearer ${tamperedToken}` })
    );

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);
  });

  test("rejects an expired JWT", async () => {
    const now = Math.floor(Date.now() / 1000);
    const expired = await testAuth.api.signJWT({
      body: {
        payload: {
          sub: buyerUser.id,
          iat: now - 120,
          exp: now - 60,
        },
      },
    });

    const result = await invokeMiddleware(
      middleware.verifyToken,
      makeRequest({ authorization: `Bearer ${expired.token}` })
    );

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);
  });

  test("rejects a valid JWT whose subject no longer exists", async () => {
    const result = await invokeMiddleware(
      middleware.verifyToken,
      makeRequest({ authorization: `Bearer ${missingUserToken}` })
    );

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);
  });

  test("rejects a valid JWT belonging to a blocked account", async () => {
    const result = await invokeMiddleware(
      middleware.verifyToken,
      makeRequest({ authorization: `Bearer ${blockedUser.token}` })
    );

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 403);
  });

  test("rejects missing credentials", async () => {
    const result = await invokeMiddleware(
      middleware.verifyToken,
      makeRequest()
    );

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);
  });

  test("preserves Admin, Seller, and Buyer RBAC for JWT requests", async () => {
    const adminResult = await invokeMiddleware(
      middleware.verifyAdmin,
      makeRequest({ authorization: `Bearer ${adminUser.token}` })
    );
    assert.equal(adminResult.nextCalled, true);
    assert.equal(adminResult.user?.role, "admin");

    const sellerResult = await invokeMiddleware(
      middleware.verifySeller,
      makeRequest({ authorization: `Bearer ${sellerUser.token}` })
    );
    assert.equal(sellerResult.nextCalled, true);
    assert.equal(sellerResult.user?.role, "seller");

    const buyerResult = await invokeMiddleware(
      middleware.verifyBuyer,
      makeRequest({ authorization: `Bearer ${buyerUser.token}` })
    );
    assert.equal(buyerResult.nextCalled, true);
    assert.equal(buyerResult.user?.role, "buyer");

    const buyerOnAdmin = await invokeMiddleware(
      middleware.verifyAdmin,
      makeRequest({ authorization: `Bearer ${buyerUser.token}` })
    );
    assert.equal(buyerOnAdmin.nextCalled, false);
    assert.equal(buyerOnAdmin.statusCode, 403);

    const sellerOnBuyer = await invokeMiddleware(
      middleware.verifyBuyer,
      makeRequest({ authorization: `Bearer ${sellerUser.token}` })
    );
    assert.equal(sellerOnBuyer.nextCalled, false);
    assert.equal(sellerOnBuyer.statusCode, 403);

    const adminOnSeller = await invokeMiddleware(
      middleware.verifySeller,
      makeRequest({ authorization: `Bearer ${adminUser.token}` })
    );
    assert.equal(adminOnSeller.nextCalled, false);
    assert.equal(adminOnSeller.statusCode, 403);
  });
});

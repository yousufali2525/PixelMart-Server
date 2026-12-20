import { fromNodeHeaders } from "better-auth/node";
import { NextFunction, Request, RequestHandler, Response } from "express";
import { Document, Filter, ObjectId } from "mongodb";
import { auth, AuthInstance } from "../config/auth";
import { getDB } from "../config/db";

export type Role = "admin" | "seller" | "buyer";
export type UserStatus = "active" | "blocked";

export interface AuthenticatedUser {
  id: string;
  role: Role;
  status: UserStatus;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      auth?: AuthenticatedUser;
    }
  }
}

type AuthFailure = { ok: false; status: 401 | 403; message: string };
type AuthResult = { ok: true; user: AuthenticatedUser } | AuthFailure;

export interface JwtClaims {
  sub?: unknown;
}

export interface AuthDependencies {
  getSessionUserId: (req: Request) => Promise<string | null>;
  verifyJwt: (token: string) => Promise<JwtClaims | null>;
  findUser: (userId: string) => Promise<Document | null>;
}

const unauthorized = (message = "Authentication required"): AuthResult => ({
  ok: false,
  status: 401,
  message,
});

const forbidden = (message: string): AuthResult => ({
  ok: false,
  status: 403,
  message,
});

export const getSessionUserId = async (
  req: Request,
  authInstance: AuthInstance = auth
): Promise<string | null> => {
  try {
    const session = (await authInstance.api.getSession({
      headers: fromNodeHeaders(req.headers ?? {}),
      query: { disableCookieCache: true },
    })) as {
      session?: { id?: unknown; userId?: unknown; expiresAt?: unknown };
      user?: { id?: unknown };
    } | null;

    const expiresAt = session?.session?.expiresAt;
    if (expiresAt instanceof Date && expiresAt.getTime() <= Date.now()) return null;
    if (typeof expiresAt === "string" && Date.parse(expiresAt) <= Date.now()) return null;

    const id = session?.session?.userId ?? session?.user?.id;
    return typeof id === "string" && id.length > 0 ? id : null;
  } catch {
    return null;
  }
};

export const verifyJwtToken = async (
  token: string,
  authInstance: AuthInstance = auth
): Promise<JwtClaims | null> => {
  if (!token) return null;

  try {
    const result = await authInstance.api.verifyJWT({
      body: { token },
    });
    const payload = result?.payload;
    return payload ? { sub: payload.sub } : null;
  } catch {
    return null;
  }
};

const getBearerToken = (req: Request): string | null => {
  const header = req.headers?.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== "string") return null;

  const match = /^Bearer\s+(\S+)$/i.exec(value.trim());
  return match?.[1] ?? null;
};

const findUser = async (userId: string): Promise<Document | null> => {
  const collection = getDB().collection<Document>("users");
  const found = await collection.findOne({
    _id: userId,
  } as unknown as Filter<Document>);
  if (found) return found;
  if (ObjectId.isValid(userId)) {
    return collection.findOne({
      _id: new ObjectId(userId),
    } as Filter<Document>);
  }
  return null;
};

const isBlocked = (user: Document): boolean =>
  user["status"] === "blocked" ||
  user["isBlocked"] === true ||
  user["blocked"] === true ||
  user["isActive"] === false ||
  user["active"] === false;

const toRole = (value: unknown): Role | null =>
  typeof value === "string" && ["admin", "seller", "buyer"].includes(value)
    ? (value as Role)
    : null;

const resolveUserId = async (
  req: Request,
  dependencies: AuthDependencies
): Promise<string | null> => {
  const sessionUserId = await dependencies.getSessionUserId(req);
  if (sessionUserId) return sessionUserId;

  const token = getBearerToken(req);
  if (!token) return null;

  const claims = await dependencies.verifyJwt(token);
  if (!claims || typeof claims.sub !== "string") return null;

  const userId = claims.sub.trim();
  return userId.length > 0 ? userId : null;
};

const respond = (res: Response, result: AuthFailure): void => {
  res.status(result.status).json({
    success: false,
    message: result.message,
  });
};

type AuthOutcome = { user?: AuthenticatedUser; handled: boolean };

const runAuthentication = async (
  req: Request,
  res: Response,
  next: NextFunction,
  authenticate: (req: Request) => Promise<AuthResult>
): Promise<AuthOutcome> => {
  try {
    const result = await authenticate(req);
    if (!result.ok) {
      respond(res, result);
      return { handled: true };
    }
    return { user: result.user, handled: false };
  } catch (error) {
    next(error);
    return { handled: true };
  }
};

const attachUser = (req: Request, res: Response, user: AuthenticatedUser): void => {
  req.user = user;
  req.auth = user;
  if (res.locals) {
    res.locals.user = user;
    res.locals.auth = user;
  }
};

export const createAuthMiddleware = (dependencies: AuthDependencies) => {
  const authenticate = async (req: Request): Promise<AuthResult> => {
    const userId = await resolveUserId(req, dependencies);
    if (!userId) return unauthorized("Invalid or expired session");

    const user = await dependencies.findUser(userId);
    if (!user) return unauthorized("Invalid or expired session");
    if (isBlocked(user)) return forbidden("Account is blocked");

    const role = toRole(user["role"]);
    if (!role) return forbidden("Insufficient permissions");

    return {
      ok: true,
      user: { id: userId, role, status: "active" },
    };
  };

  const verifyToken: RequestHandler = async (req, res, next) => {
    const { user, handled } = await runAuthentication(req, res, next, authenticate);
    if (handled || !user || res.headersSent) return;

    attachUser(req, res, user);
    next();
  };

  const verifyRole = (required: Role): RequestHandler => async (req, res, next) => {
    const { user, handled } = await runAuthentication(req, res, next, authenticate);
    if (handled || !user || res.headersSent) return;

    if (user.role !== required) {
      res.status(403).json({
        success: false,
        message: "Insufficient permissions",
      });
      return;
    }

    attachUser(req, res, user);
    next();
  };

  return {
    verifyToken,
    verifyAdmin: verifyRole("admin"),
    verifySeller: verifyRole("seller"),
    verifyBuyer: verifyRole("buyer"),
  };
};

const defaultDependencies: AuthDependencies = {
  getSessionUserId: (req) => getSessionUserId(req),
  verifyJwt: (token) => verifyJwtToken(token),
  findUser,
};

const defaultAuthMiddleware = createAuthMiddleware(defaultDependencies);

export const verifyToken = defaultAuthMiddleware.verifyToken;
export const verifyAdmin = defaultAuthMiddleware.verifyAdmin;
export const verifySeller = defaultAuthMiddleware.verifySeller;
export const verifyBuyer = defaultAuthMiddleware.verifyBuyer;

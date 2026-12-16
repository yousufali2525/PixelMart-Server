import { fromNodeHeaders } from "better-auth/node";
import { NextFunction, Request, RequestHandler, Response } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { Document, Filter, ObjectId } from "mongodb";
import { auth } from "../config/auth";
import { getDB } from "../config/db";

export type Role = "admin" | "seller" | "buyer";

export interface AuthenticatedUser {
  id: string;
  role: Role;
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

const getBearerToken = (req: Request): string | null => {
  const header = req.headers?.authorization;
  if (!header) return null;
  const [scheme, token] = header.trim().split(/\s+/);
  if (!token || !scheme || scheme.toLowerCase() !== "bearer") return null;
  return token;
};

const hasSessionCredential = (req: Request): boolean => {
  const bearer = getBearerToken(req);
  const cookies = req.cookies as Record<string, unknown> | undefined;
  return (
    Boolean(bearer) ||
    Boolean(cookies?.["better-auth.session_token"]) ||
    Boolean(cookies?.["__Secure-better-auth.session_token"])
  );
};

const idFromPayload = (payload: unknown): string | null => {
  if (!payload || typeof payload !== "object") return null;
  const candidate = payload as JwtPayload & {
    id?: unknown;
    userId?: unknown;
  };
  const value = candidate.sub ?? candidate.userId ?? candidate.id;
  return typeof value === "string" && value.length > 0 ? value : null;
};

const verifyWithBetterAuthJwt = async (token: string): Promise<string | null> => {
  try {
    const verify = (auth.api as unknown as Record<string, unknown>)["verifyJWT"];
    if (typeof verify !== "function") return null;
    const result = await (
      verify as (input: { body: { token: string } }) => Promise<{
        payload?: unknown;
      } | null>
    )({ body: { token } });
    return idFromPayload(result?.payload);
  } catch {
    return null;
  }
};

const verifyWithJwtSecret = (token: string): string | null => {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    return idFromPayload(jwt.verify(token, secret));
  } catch {
    return null;
  }
};

const verifyWithSession = async (req: Request): Promise<string | null> => {
  if (!hasSessionCredential(req)) return null;
  try {
    const data = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers ?? {}),
      query: { disableCookieCache: true },
    });
    const session = data as
      | { session?: { userId?: unknown }; user?: { id?: unknown } }
      | null;
    const value = session?.session?.userId ?? session?.user?.id;
    return typeof value === "string" && value.length > 0 ? value : null;
  } catch {
    return null;
  }
};

const getVerifiedUserId = async (req: Request): Promise<string | null> => {
  const bearer = getBearerToken(req);
  if (bearer && bearer.split(".").length === 3) {
    const verified = await verifyWithBetterAuthJwt(bearer);
    if (verified) return verified;

    const secretVerified = verifyWithJwtSecret(bearer);
    if (secretVerified) return secretVerified;
  }

  return verifyWithSession(req);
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
  user["isBlocked"] === true ||
  user["blocked"] === true ||
  user["status"] === "blocked" ||
  user["isActive"] === false ||
  user["active"] === false;

const toRole = (value: unknown): Role | null =>
  typeof value === "string" && ["admin", "seller", "buyer"].includes(value)
    ? (value as Role)
    : null;

const authenticate = async (req: Request): Promise<AuthResult> => {
  const userId = await getVerifiedUserId(req);
  if (!userId) return unauthorized("Authentication required");

  try {
    const user = await findUser(userId);
    if (!user) return unauthorized("Invalid or expired token");
    if (isBlocked(user)) return forbidden("Account is blocked");

    const role = toRole(user["role"]);
    if (!role) return forbidden("Insufficient permissions");

    return { ok: true, user: { id: userId, role } };
  } catch (error) {
    throw error;
  }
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
  next: NextFunction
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

export const verifyToken: RequestHandler = async (req, res, next) => {
  const { user, handled } = await runAuthentication(req, res, next);
  if (handled || !user || res.headersSent) return;

  attachUser(req, res, user);
  next();
};

const verifyRole = (required: Role): RequestHandler => async (req, res, next) => {
  const { user, handled } = await runAuthentication(req, res, next);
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

export const verifyAdmin = verifyRole("admin");
export const verifySeller = verifyRole("seller");
export const verifyBuyer = verifyRole("buyer");

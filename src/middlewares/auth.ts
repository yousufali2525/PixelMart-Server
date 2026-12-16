import { fromNodeHeaders } from "better-auth/node";
import { NextFunction, Request, RequestHandler, Response } from "express";
import { Document, Filter, ObjectId } from "mongodb";
import { auth } from "../config/auth";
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

const getSessionUserId = async (req: Request): Promise<string | null> => {
  try {
    const session = (await auth.api.getSession({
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

const authenticate = async (req: Request): Promise<AuthResult> => {
  const userId = await getSessionUserId(req);
  if (!userId) return unauthorized("Invalid or expired session");

  const user = await findUser(userId);
  if (!user) return unauthorized("Invalid or expired session");
  if (isBlocked(user)) return forbidden("Account is blocked");

  const role = toRole(user["role"]);
  if (!role) return forbidden("Insufficient permissions");

  return {
    ok: true,
    user: { id: userId, role, status: "active" },
  };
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

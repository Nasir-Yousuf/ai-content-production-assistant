import "server-only";

import { createHash, randomBytes } from "node:crypto";
import type { Db, ObjectId } from "mongodb";
import { cookies } from "next/headers";

import { AuthError } from "@/lib/auth/errors";
import { getServerEnv } from "@/lib/config/env";
import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import { getInitializedDatabase, isMongoConfigured } from "@/lib/db/mongodb";

export const SESSION_COOKIE_NAME = "castcraft_session";

export interface UserDocument {
  _id: ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  role: "user" | "admin";
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionDocument {
  _id: ObjectId;
  tokenHash: string;
  userId: ObjectId;
  expiresAt: Date;
  createdAt: Date;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function isEmailInAdminList(email: string): boolean {
  const env = getServerEnv();
  if (!env.ADMIN_EMAILS) return false;
  const admins = env.ADMIN_EMAILS.split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(email.trim().toLowerCase());
}

export async function createSession(
  userId: ObjectId,
  db?: Db
): Promise<{ rawToken: string; expiresAt: Date }> {
  const database = db ?? (await getInitializedDatabase());
  const ttlDays = getServerEnv().AUTH_SESSION_TTL_DAYS;
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);

  await database
    .collection<Omit<SessionDocument, "_id">>(MONGODB_COLLECTIONS.sessions)
    .insertOne({
      tokenHash,
      userId,
      expiresAt,
      createdAt: now,
    });

  return { rawToken, expiresAt };
}

export async function getSessionFromToken(
  rawToken: string | undefined | null,
  db?: Db
): Promise<SessionUser | null> {
  if (!rawToken || rawToken.length < 20) return null;
  if (!db && !isMongoConfigured()) return null;

  const database = db ?? (await getInitializedDatabase());
  const tokenHash = hashSessionToken(rawToken);

  const session = await database
    .collection<SessionDocument>(MONGODB_COLLECTIONS.sessions)
    .findOne({ tokenHash, expiresAt: { $gt: new Date() } });

  if (!session) return null;

  const user = await database
    .collection<UserDocument>(MONGODB_COLLECTIONS.users)
    .findOne(
      { _id: session.userId },
      { projection: { name: 1, email: 1, role: 1 } }
    );

  if (!user) return null;

  return {
    id: user._id.toHexString(),
    name: user.name,
    email: user.email,
    role: user.role === "admin" || isEmailInAdminList(user.email) ? "admin" : "user",
  };
}

export async function deleteSessionByToken(
  rawToken: string | undefined | null,
  db?: Db
): Promise<void> {
  if (!rawToken) return;
  if (!db && !isMongoConfigured()) return;
  const database = db ?? (await getInitializedDatabase());
  const tokenHash = hashSessionToken(rawToken);
  await database
    .collection<SessionDocument>(MONGODB_COLLECTIONS.sessions)
    .deleteOne({ tokenHash });
}

export function extractTokenFromCookieHeader(
  cookieHeader: string | null
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export async function getCurrentSession(
  request?: Request,
  db?: Db
): Promise<SessionUser | null> {
  try {
    const token = request
      ? extractTokenFromCookieHeader(request.headers.get("cookie"))
      : (await cookies()).get(SESSION_COOKIE_NAME)?.value ?? null;
    return await getSessionFromToken(token, db);
  } catch {
    return null;
  }
}

export async function requireSession(
  request?: Request,
  db?: Db
): Promise<SessionUser> {
  const session = await getCurrentSession(request, db);
  if (!session) {
    throw new AuthError(
      "UNAUTHENTICATED",
      "Authentication required. Please sign in to continue.",
      401
    );
  }
  return session;
}

export function buildSessionCookieHeader(
  rawToken: string,
  expiresAt: Date
): string {
  const isProd = process.env.NODE_ENV === "production";
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Expires=${expiresAt.toUTCString()}`,
    ...(isProd ? ["Secure"] : []),
  ];
  return attrs.join("; ");
}

export function buildClearSessionCookieHeader(): string {
  const isProd = process.env.NODE_ENV === "production";
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    ...(isProd ? ["Secure"] : []),
  ];
  return attrs.join("; ");
}

export function authErrorResponse(error: AuthError) {
  return Response.json(
    { error: error.toPublicPayload() },
    { status: error.status, headers: { "Cache-Control": "no-store" } }
  );
}

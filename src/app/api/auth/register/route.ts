import { authApiRateLimiter } from "@/lib/ai/rate-limit";
import {
  AuthError,
  authErrorResponse,
  buildSessionCookieHeader,
  createSession,
  hashPassword,
  isEmailInAdminList,
  type UserDocument,
} from "@/lib/auth";
import { getInitializedDatabase, MONGODB_COLLECTIONS } from "@/lib/db";
import {
  databaseErrorResponse,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { registerSchema } from "@/lib/validation";

function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "local";
}

export async function POST(request: Request) {
  const rl = authApiRateLimiter.check(`register:${getClientIp(request)}`);
  if (!rl.allowed) {
    return Response.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Too many registration attempts. Please try again later.",
        },
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.retryAfterSeconds),
        },
      }
    );
  }

  try {
    const raw = await readBoundedJson(request, 16 * 1024);
    const input = validateWithZod(registerSchema, raw);
    const db = await getInitializedDatabase();
    const usersCol = db.collection<Omit<UserDocument, "_id">>(
      MONGODB_COLLECTIONS.users
    );

    const existing = await usersCol.findOne({ email: input.email });
    if (existing) {
      return authErrorResponse(
        new AuthError(
          "EMAIL_EXISTS",
          "An account with this email already exists.",
          409
        )
      );
    }

    const now = new Date();
    const passwordHash = await hashPassword(input.password);
    const role = isEmailInAdminList(input.email) ? "admin" : "user";

    const inserted = await usersCol.insertOne({
      name: input.name,
      email: input.email,
      passwordHash,
      role,
      createdAt: now,
      updatedAt: now,
    });

    const { rawToken, expiresAt } = await createSession(inserted.insertedId, db);

    return Response.json(
      {
        data: {
          user: {
            id: inserted.insertedId.toHexString(),
            name: input.name,
            email: input.email,
            role,
          },
        },
      },
      {
        status: 201,
        headers: {
          "Cache-Control": "no-store",
          "Set-Cookie": buildSessionCookieHeader(rawToken, expiresAt),
        },
      }
    );
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

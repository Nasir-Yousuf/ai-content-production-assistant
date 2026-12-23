import { authApiRateLimiter } from "@/lib/ai/rate-limit";
import {
  AuthError,
  authErrorResponse,
  buildSessionCookieHeader,
  createSession,
  isEmailInAdminList,
  verifyPassword,
  type UserDocument,
} from "@/lib/auth";
import { getInitializedDatabase, MONGODB_COLLECTIONS } from "@/lib/db";
import {
  databaseErrorResponse,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { loginSchema } from "@/lib/validation";

function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "local";
}

export async function POST(request: Request) {
  const rl = authApiRateLimiter.check(`login:${getClientIp(request)}`);
  if (!rl.allowed) {
    return Response.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Too many login attempts. Please wait and try again.",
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
    const input = validateWithZod(loginSchema, raw);
    const db = await getInitializedDatabase();

    const user = await db
      .collection<UserDocument>(MONGODB_COLLECTIONS.users)
      .findOne({ email: input.email });

    // Generic error message prevents account enumeration.
    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
      return authErrorResponse(
        new AuthError(
          "INVALID_CREDENTIALS",
          "Invalid email or password.",
          401
        )
      );
    }

    const { rawToken, expiresAt } = await createSession(user._id, db);
    const role =
      user.role === "admin" || isEmailInAdminList(user.email)
        ? "admin"
        : "user";

    return Response.json(
      {
        data: {
          user: {
            id: user._id.toHexString(),
            name: user.name,
            email: user.email,
            role,
          },
        },
      },
      {
        status: 200,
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

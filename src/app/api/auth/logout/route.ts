import {
  buildClearSessionCookieHeader,
  deleteSessionByToken,
  extractTokenFromCookieHeader,
} from "@/lib/auth";

export async function POST(request: Request) {
  const token = extractTokenFromCookieHeader(request.headers.get("cookie"));
  try {
    await deleteSessionByToken(token);
  } catch {
    // Still clear client cookie even if DB is temporarily unreachable.
  }

  return Response.json(
    { data: { loggedOut: true } },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": buildClearSessionCookieHeader(),
      },
    }
  );
}

import { AuthError, authErrorResponse, getCurrentSession } from "@/lib/auth";

export async function GET(request: Request) {
  const user = await getCurrentSession(request);
  if (!user) {
    return authErrorResponse(
      new AuthError("UNAUTHENTICATED", "Not signed in.", 401)
    );
  }

  return Response.json(
    { data: { user } },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

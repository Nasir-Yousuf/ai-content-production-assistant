import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { getOverviewStats } from "@/lib/db";
import { databaseErrorResponse, jsonOk } from "@/lib/http/api-helpers";

export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    const stats = await getOverviewStats(undefined, session.id);
    return jsonOk(stats);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

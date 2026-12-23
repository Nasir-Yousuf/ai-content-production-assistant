import { getOverviewStats } from "@/lib/db";
import { databaseErrorResponse, jsonOk } from "@/lib/http/api-helpers";

export async function GET() {
  try {
    const stats = await getOverviewStats();
    return jsonOk(stats);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

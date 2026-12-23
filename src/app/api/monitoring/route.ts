import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { connection, NextResponse } from "next/server";

import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { getServerEnv } from "@/lib/config/env";
import { getObservabilitySnapshot } from "@/lib/observability/metrics";

function readLatestEvalReport(): unknown | null {
  try {
    const reportPath = path.resolve(process.cwd(), "evals/latest-report.json");
    if (!existsSync(reportPath)) return null;
    return JSON.parse(readFileSync(reportPath, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Developer-facing observability endpoint.
 * Requires authentication; when ADMIN_EMAILS is set, restricts access to admin accounts.
 */
export async function GET(request: Request) {
  await connection();
  try {
    const session = await requireSession(request);
    const hasAdminList = Boolean(getServerEnv().ADMIN_EMAILS);
    if (hasAdminList && session.role !== "admin") {
      return authErrorResponse(
        new AuthError(
          "FORBIDDEN",
          "Developer monitoring is restricted to admin accounts.",
          403
        )
      );
    }

    return NextResponse.json(
      {
        data: {
          observability: getObservabilitySnapshot(),
          evaluation: readLatestEvalReport(),
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return NextResponse.json(
      { error: { code: "MONITORING_ERROR", message: "Unable to load monitoring snapshot." } },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

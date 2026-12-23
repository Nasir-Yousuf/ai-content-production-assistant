import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { connection, NextResponse } from "next/server";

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
 * Returns only safe aggregated metadata (latencies, token totals, estimated costs,
 * error categories, and synthetic eval results) — never API keys, URIs, or transcript text.
 */
export async function GET() {
  await connection();
  return NextResponse.json(
    {
      data: {
        observability: getObservabilitySnapshot(),
        evaluation: readLatestEvalReport(),
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

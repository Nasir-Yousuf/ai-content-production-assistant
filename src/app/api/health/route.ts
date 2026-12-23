import { NextResponse } from "next/server";

import { getIntegrationReadiness } from "@/lib/config/env";

/**
 * Lightweight read-only readiness endpoint.
 * Returns only boolean configuration status and non-secret model/index names.
 */
export async function GET() {
  const readiness = getIntegrationReadiness();

  return NextResponse.json({
    status: "ok",
    phase: 8,
    services: {
      gemini: {
        configured: readiness.gemini.configured,
        model: readiness.gemini.model,
        embeddingModel: readiness.gemini.embeddingModel,
        embeddingDimensions: readiness.gemini.embeddingDimensions,
      },
      mongodb: {
        configured: readiness.mongodb.configured,
        databaseName: readiness.mongodb.databaseName,
        vectorIndexName: readiness.mongodb.vectorIndexName,
      },
      auth: {
        enabled: true,
      },
    },
  });
}

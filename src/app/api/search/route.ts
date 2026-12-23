import { generateApiRateLimiter, GeminiServiceError } from "@/lib/ai";
import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { semanticSearchTranscripts } from "@/lib/embeddings/pipeline";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { recordAiEvent } from "@/lib/observability/metrics";
import { transcriptSearchSchema } from "@/lib/validation";

function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "local";
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const rl = generateApiRateLimiter.check(`search:${getClientIp(request)}`);
  if (!rl.allowed) {
    return Response.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Too many search requests. Please wait briefly.",
          retryable: true,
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
    const raw = await readBoundedJson(request, 32 * 1024);
    const input = validateWithZod(transcriptSearchSchema, raw);
    const session = await requireSession(request);

    const response = await semanticSearchTranscripts(input, {
      ownerId: session.id,
      embedOptions: { signal: request.signal },
    });

    recordAiEvent({
      operation: "search",
      status: "ok",
      latencyMs: Date.now() - startedAt,
      model: response.embeddingModel,
    });

    return jsonOk(response);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    recordAiEvent({
      operation: "search",
      status: "error",
      latencyMs: Date.now() - startedAt,
      errorCode: error instanceof GeminiServiceError ? error.code : "SEARCH_ERROR",
      errorCategory: "retrieval",
    });
    if (error instanceof GeminiServiceError) {
      return Response.json(
        { error: error.toPublicPayload() },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return databaseErrorResponse(error);
  }
}

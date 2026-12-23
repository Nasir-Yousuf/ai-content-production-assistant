import { classifyGeminiError, GeminiServiceError } from "@/lib/ai/errors";
import { indexingApiRateLimiter } from "@/lib/ai/rate-limit";
import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { indexTranscript } from "@/lib/embeddings/pipeline";
import {
  databaseErrorResponse,
  jsonOk,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { recordAiEvent } from "@/lib/observability/metrics";
import { indexTranscriptOptionsSchema } from "@/lib/validation";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "local";
}

export async function POST(request: Request, context: RouteContext) {
  const startedAt = Date.now();
  const rl = indexingApiRateLimiter.check(`index:${getClientIp(request)}`);
  if (!rl.allowed) {
    return Response.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Too many indexing requests. Please wait before retrying.",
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
    const session = await requireSession(request);
    const { id } = await context.params;
    const rawText = await request.text();
    const rawBody = rawText.trim() ? JSON.parse(rawText) : {};
    const options = validateWithZod(indexTranscriptOptionsSchema, rawBody);

    const result = await indexTranscript(id, {
      force: options.force,
      ownerId: session.id,
      chunkSizeChars: options.chunkSizeChars,
      chunkOverlapChars: options.chunkOverlapChars,
      embedOptions: { signal: request.signal },
    });

    recordAiEvent({
      operation: "embed",
      status: "ok",
      latencyMs: Date.now() - startedAt,
      model: result.embeddingModel,
    });

    return jsonOk(result, 200);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    recordAiEvent({
      operation: "embed",
      status: "error",
      latencyMs: Date.now() - startedAt,
      errorCode: error instanceof GeminiServiceError ? error.code : "EMBED_ERROR",
      errorCategory: "embedding",
    });
    if (error instanceof GeminiServiceError) {
      return Response.json(
        { error: error.toPublicPayload() },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (error instanceof SyntaxError) {
      return Response.json(
        {
          error: {
            code: "INVALID_INPUT",
            message: "Request body must be valid JSON.",
          },
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (error instanceof Error && error.name === "GeminiServiceError") {
      const classified = classifyGeminiError(error);
      return Response.json(
        { error: classified.toPublicPayload() },
        { status: classified.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return databaseErrorResponse(error);
  }
}

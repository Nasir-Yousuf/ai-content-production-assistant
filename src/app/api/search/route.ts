import { GeminiServiceError } from "@/lib/ai/errors";
import { databaseErrorResponse, jsonOk, readBoundedJson, validateWithZod } from "@/lib/http/api-helpers";
import { semanticSearchTranscripts } from "@/lib/embeddings/pipeline";
import { transcriptSearchSchema } from "@/lib/validation";
import { recordAiEvent } from "@/lib/observability/metrics";

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const raw = await readBoundedJson(request, 32 * 1024);
    const input = validateWithZod(transcriptSearchSchema, raw);

    const response = await semanticSearchTranscripts(input, {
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

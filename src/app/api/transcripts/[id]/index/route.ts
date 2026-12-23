import { classifyGeminiError, GeminiServiceError } from "@/lib/ai/errors";
import { databaseErrorResponse, jsonOk, validateWithZod } from "@/lib/http/api-helpers";
import { indexTranscript } from "@/lib/embeddings/pipeline";
import { indexTranscriptOptionsSchema } from "@/lib/validation";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const rawText = await request.text();
    const rawBody = rawText.trim() ? JSON.parse(rawText) : {};
    const options = validateWithZod(indexTranscriptOptionsSchema, rawBody);

    const result = await indexTranscript(id, {
      force: options.force,
      chunkSizeChars: options.chunkSizeChars,
      chunkOverlapChars: options.chunkOverlapChars,
      embedOptions: { signal: request.signal },
    });

    return jsonOk(result, 200);
  } catch (error) {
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
    if (
      error instanceof Error &&
      error.name === "GeminiServiceError"
    ) {
      const classified = classifyGeminiError(error);
      return Response.json(
        { error: classified.toPublicPayload() },
        { status: classified.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return databaseErrorResponse(error);
  }
}

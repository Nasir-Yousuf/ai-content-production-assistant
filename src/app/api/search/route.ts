import { GeminiServiceError } from "@/lib/ai/errors";
import { databaseErrorResponse, jsonOk, readBoundedJson, validateWithZod } from "@/lib/http/api-helpers";
import { semanticSearchTranscripts } from "@/lib/embeddings/pipeline";
import { transcriptSearchSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const raw = await readBoundedJson(request, 32 * 1024);
    const input = validateWithZod(transcriptSearchSchema, raw);

    const response = await semanticSearchTranscripts(input, {
      embedOptions: { signal: request.signal },
    });

    return jsonOk(response);
  } catch (error) {
    if (error instanceof GeminiServiceError) {
      return Response.json(
        { error: error.toPublicPayload() },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return databaseErrorResponse(error);
  }
}

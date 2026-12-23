import {
  deleteTranscript,
  getTranscriptById,
  updateTranscript,
} from "@/lib/db";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import {
  TRANSCRIPT_MAX_FILE_BYTES,
  updateTranscriptSchema,
} from "@/lib/validation";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const transcript = await getTranscriptById(id);
    return jsonOk(transcript);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const raw = await readBoundedJson(request, TRANSCRIPT_MAX_FILE_BYTES);
    const input = validateWithZod(updateTranscriptSchema, raw);
    const updated = await updateTranscript(id, input);
    return jsonOk(updated);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const result = await deleteTranscript(id);
    return jsonOk(result);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

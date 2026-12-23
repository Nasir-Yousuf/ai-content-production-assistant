import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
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

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await requireSession(request);
    const { id } = await context.params;
    const transcript = await getTranscriptById(id, undefined, session.id);
    return jsonOk(transcript);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await requireSession(request);
    const { id } = await context.params;
    const raw = await readBoundedJson(request, TRANSCRIPT_MAX_FILE_BYTES);
    const input = validateWithZod(updateTranscriptSchema, raw);
    const updated = await updateTranscript(id, input, undefined, session.id);
    return jsonOk(updated);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const session = await requireSession(request);
    const { id } = await context.params;
    const result = await deleteTranscript(id, undefined, session.id);
    return jsonOk(result);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

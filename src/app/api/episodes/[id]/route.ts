import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import {
  deleteEpisode,
  getEpisodeById,
  getTranscriptByEpisodeId,
  listGeneratedAssets,
  updateEpisode,
} from "@/lib/db";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { updateEpisodeSchema } from "@/lib/validation";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await requireSession(request);
    const { id } = await context.params;
    const [episode, transcript, generatedAssets] = await Promise.all([
      getEpisodeById(id, undefined, session.id),
      getTranscriptByEpisodeId(id, undefined, session.id),
      listGeneratedAssets({ episodeId: id, ownerId: session.id }),
    ]);
    return jsonOk({ episode, transcript, generatedAssets });
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await requireSession(request);
    const { id } = await context.params;
    const raw = await readBoundedJson(request, 64 * 1024);
    const input = validateWithZod(updateEpisodeSchema, raw);
    const updated = await updateEpisode(id, input, undefined, session.id);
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
    const result = await deleteEpisode(id, undefined, session.id);
    return jsonOk(result);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

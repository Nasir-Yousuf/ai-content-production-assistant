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

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const [episode, transcript, generatedAssets] = await Promise.all([
      getEpisodeById(id),
      getTranscriptByEpisodeId(id),
      listGeneratedAssets({ episodeId: id }),
    ]);
    return jsonOk({ episode, transcript, generatedAssets });
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const raw = await readBoundedJson(request, 64 * 1024);
    const input = validateWithZod(updateEpisodeSchema, raw);
    const updated = await updateEpisode(id, input);
    return jsonOk(updated);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const result = await deleteEpisode(id);
    return jsonOk(result);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

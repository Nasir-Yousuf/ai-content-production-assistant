import {
  deletePodcast,
  getPodcastById,
  listEpisodes,
  updatePodcast,
} from "@/lib/db";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { updatePodcastSchema } from "@/lib/validation";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const [podcast, episodes] = await Promise.all([
      getPodcastById(id),
      listEpisodes({ podcastId: id }),
    ]);
    return jsonOk({ podcast, episodes });
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const raw = await readBoundedJson(request, 64 * 1024);
    const input = validateWithZod(updatePodcastSchema, raw);
    const updated = await updatePodcast(id, input);
    return jsonOk(updated);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const result = await deletePodcast(id);
    return jsonOk(result);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

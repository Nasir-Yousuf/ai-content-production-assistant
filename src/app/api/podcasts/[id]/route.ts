import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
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

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await requireSession(request);
    const { id } = await context.params;
    const [podcast, episodes] = await Promise.all([
      getPodcastById(id, undefined, session.id),
      listEpisodes({ podcastId: id, ownerId: session.id }),
    ]);
    return jsonOk({ podcast, episodes });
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
    const input = validateWithZod(updatePodcastSchema, raw);
    const updated = await updatePodcast(id, input, undefined, session.id);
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
    const result = await deletePodcast(id, undefined, session.id);
    return jsonOk(result);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

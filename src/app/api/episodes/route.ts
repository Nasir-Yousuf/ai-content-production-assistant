import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { createEpisode, listEpisodes } from "@/lib/db";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { createEpisodeSchema } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    const { searchParams } = new URL(request.url);
    const podcastId = searchParams.get("podcastId") || undefined;
    const episodes = await listEpisodes({ podcastId, ownerId: session.id });
    return jsonOk(episodes);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession(request);
    const raw = await readBoundedJson(request, 64 * 1024);
    const input = validateWithZod(createEpisodeSchema, raw);
    const created = await createEpisode(input, undefined, session.id);
    return jsonOk(created, 201);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { createPodcast, listPodcasts } from "@/lib/db";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { createPodcastSchema } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    const podcasts = await listPodcasts(undefined, session.id);
    return jsonOk(podcasts);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession(request);
    const raw = await readBoundedJson(request, 64 * 1024);
    const input = validateWithZod(createPodcastSchema, raw);
    const created = await createPodcast(input, undefined, session.id);
    return jsonOk(created, 201);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

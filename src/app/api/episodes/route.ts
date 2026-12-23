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
    const { searchParams } = new URL(request.url);
    const podcastId = searchParams.get("podcastId") || undefined;
    const episodes = await listEpisodes({ podcastId });
    return jsonOk(episodes);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const raw = await readBoundedJson(request, 64 * 1024);
    const input = validateWithZod(createEpisodeSchema, raw);
    const created = await createEpisode(input);
    return jsonOk(created, 201);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

import {
  createPodcast,
  listPodcasts,
} from "@/lib/db";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import { createPodcastSchema } from "@/lib/validation";

export async function GET() {
  try {
    const podcasts = await listPodcasts();
    return jsonOk(podcasts);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const raw = await readBoundedJson(request, 64 * 1024);
    const input = validateWithZod(createPodcastSchema, raw);
    const created = await createPodcast(input);
    return jsonOk(created, 201);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

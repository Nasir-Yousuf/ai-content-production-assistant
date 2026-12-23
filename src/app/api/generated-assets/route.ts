import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { createGeneratedAsset, listGeneratedAssets } from "@/lib/db";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import {
  generationTaskTypeSchema,
  saveGeneratedAssetSchema,
  type GenerationTaskType,
} from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    const { searchParams } = new URL(request.url);
    const episodeId = searchParams.get("episodeId") || undefined;
    const podcastId = searchParams.get("podcastId") || undefined;
    const rawType = searchParams.get("generationType");

    let generationType: GenerationTaskType | undefined;
    if (rawType) {
      const parsedType = generationTaskTypeSchema.safeParse(rawType);
      if (parsedType.success) {
        generationType = parsedType.data;
      }
    }

    const assets = await listGeneratedAssets({
      episodeId,
      podcastId,
      generationType,
      ownerId: session.id,
    });
    return jsonOk(assets);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession(request);
    const raw = await readBoundedJson(request, 512 * 1024);
    const input = validateWithZod(saveGeneratedAssetSchema, raw);
    const created = await createGeneratedAsset(input, undefined, session.id);
    return jsonOk(created, 201);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

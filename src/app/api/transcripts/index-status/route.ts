import { getServerEnv } from "@/lib/config/env";
import {
  ensureAtlasVectorSearchIndex,
  getAtlasVectorSearchIndexStatus,
  getInitializedDatabase,
} from "@/lib/db";
import { databaseErrorResponse, jsonOk } from "@/lib/http/api-helpers";

export async function GET() {
  try {
    const env = getServerEnv();
    const db = await getInitializedDatabase();
    const status = await getAtlasVectorSearchIndexStatus(
      db,
      env.MONGODB_VECTOR_INDEX_NAME,
      env.GEMINI_EMBEDDING_DIMENSIONS
    );
    return jsonOk(status);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function POST() {
  try {
    const env = getServerEnv();
    const db = await getInitializedDatabase();
    const result = await ensureAtlasVectorSearchIndex(
      db,
      env.MONGODB_VECTOR_INDEX_NAME,
      env.GEMINI_EMBEDDING_DIMENSIONS
    );
    return jsonOk(result, result.created ? 201 : 200);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

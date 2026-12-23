import "server-only";

import type { Db } from "mongodb";

import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import type { OverviewStatsDto } from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";

export async function getOverviewStats(
  db?: Db,
  ownerId?: string
): Promise<OverviewStatsDto> {
  const database = db ?? (await getInitializedDatabase());
  const filter = ownerId ? { ownerId } : {};

  const [podcasts, episodes, transcripts, generatedAssets] = await Promise.all([
    database.collection(MONGODB_COLLECTIONS.podcasts).countDocuments(filter),
    database.collection(MONGODB_COLLECTIONS.episodes).countDocuments(filter),
    database.collection(MONGODB_COLLECTIONS.transcripts).countDocuments(filter),
    database
      .collection(MONGODB_COLLECTIONS.generatedAssets)
      .countDocuments(filter),
  ]);

  return { podcasts, episodes, transcripts, generatedAssets };
}

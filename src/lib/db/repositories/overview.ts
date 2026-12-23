import "server-only";

import type { Db } from "mongodb";

import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import type { OverviewStatsDto } from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";

export async function getOverviewStats(db?: Db): Promise<OverviewStatsDto> {
  const database = db ?? (await getInitializedDatabase());

  const [podcasts, episodes, transcripts, generatedAssets] = await Promise.all([
    database.collection(MONGODB_COLLECTIONS.podcasts).countDocuments({}),
    database.collection(MONGODB_COLLECTIONS.episodes).countDocuments({}),
    database.collection(MONGODB_COLLECTIONS.transcripts).countDocuments({}),
    database
      .collection(MONGODB_COLLECTIONS.generatedAssets)
      .countDocuments({}),
  ]);

  return { podcasts, episodes, transcripts, generatedAssets };
}

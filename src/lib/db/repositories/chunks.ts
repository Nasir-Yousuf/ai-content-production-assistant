import "server-only";

import type { Db } from "mongodb";

import {
  MONGODB_COLLECTIONS,
  VECTOR_SEARCH_CONFIG,
} from "@/lib/db/collections";
import {
  parseObjectId,
  type EpisodeDocument,
  type PodcastDocument,
  type SearchResultDto,
  type TranscriptChunkDocument,
} from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";

async function resolveDb(db?: Db): Promise<Db> {
  return db ?? (await getInitializedDatabase());
}

export async function listChunksByTranscriptId(
  transcriptId: string,
  db?: Db
): Promise<TranscriptChunkDocument[]> {
  const database = await resolveDb(db);
  const transcriptObjectId = parseObjectId(transcriptId, "transcriptId");

  return database
    .collection<TranscriptChunkDocument>(MONGODB_COLLECTIONS.transcriptChunks)
    .find({ transcriptId: transcriptObjectId })
    .sort({ chunkIndex: 1 })
    .toArray();
}

export interface VectorSearchQueryOptions {
  vectorIndexName?: string;
  ownerId?: string;
  podcastId?: string;
  episodeId?: string;
  limit?: number;
  minScore?: number;
  numCandidates?: number;
}

interface RawVectorSearchRow extends TranscriptChunkDocument {
  score: number;
}

/**
 * Executes a MongoDB Atlas `$vectorSearch` aggregation query over `transcript_chunks`.
 * Supports optional `podcastId` and `episodeId` pre-filters and enriches hits with
 * episode and podcast titles.
 */
export async function searchTranscriptChunksByVector(
  queryVector: number[],
  options?: VectorSearchQueryOptions,
  db?: Db
): Promise<SearchResultDto[]> {
  const database = await resolveDb(db);
  const indexName =
    options?.vectorIndexName ?? VECTOR_SEARCH_CONFIG.defaultIndexName;
  const limit = Math.max(1, Math.min(25, options?.limit ?? 8));
  const minScore = options?.minScore ?? 0.45;
  const numCandidates = options?.numCandidates ?? Math.max(limit * 15, 100);

  const filter: Record<string, unknown> = {};
  if (options?.ownerId) {
    filter.ownerId = options.ownerId;
  }
  if (options?.podcastId) {
    filter.podcastId = parseObjectId(options.podcastId, "podcastId");
  }
  if (options?.episodeId) {
    filter.episodeId = parseObjectId(options.episodeId, "episodeId");
  }

  const vectorSearchStage: Record<string, unknown> = {
    index: indexName,
    path: VECTOR_SEARCH_CONFIG.embeddingField,
    queryVector,
    numCandidates,
    limit,
    ...(Object.keys(filter).length > 0 ? { filter } : {}),
  };

  const pipeline = [
    { $vectorSearch: vectorSearchStage },
    {
      $project: {
        chunkId: 1,
        transcriptId: 1,
        episodeId: 1,
        podcastId: 1,
        chunkIndex: 1,
        text: 1,
        startSeconds: 1,
        endSeconds: 1,
        startTimestamp: 1,
        endTimestamp: 1,
        speaker: 1,
        embeddingModel: 1,
        score: { $meta: "vectorSearchScore" },
      },
    },
    { $match: { score: { $gte: minScore } } },
  ];

  const rows = (await database
    .collection<TranscriptChunkDocument>(MONGODB_COLLECTIONS.transcriptChunks)
    .aggregate<RawVectorSearchRow>(pipeline)
    .toArray()) as RawVectorSearchRow[];

  if (rows.length === 0) return [];

  const episodeIds = [
    ...new Map(
      rows.map((r) => [r.episodeId.toHexString(), r.episodeId])
    ).values(),
  ];
  const podcastIds = [
    ...new Map(
      rows.map((r) => [r.podcastId.toHexString(), r.podcastId])
    ).values(),
  ];

  const [episodes, podcasts] = await Promise.all([
    database
      .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
      .find({ _id: { $in: episodeIds } }, { projection: { title: 1 } })
      .toArray(),
    database
      .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
      .find({ _id: { $in: podcastIds } }, { projection: { title: 1 } })
      .toArray(),
  ]);

  const episodeTitles = new Map(
    episodes.map((e) => [e._id.toHexString(), e.title])
  );
  const podcastTitles = new Map(
    podcasts.map((p) => [p._id.toHexString(), p.title])
  );

  return rows.map((row) => ({
    chunkId: row.chunkId,
    transcriptId: row.transcriptId.toHexString(),
    episodeId: row.episodeId.toHexString(),
    ...(episodeTitles.has(row.episodeId.toHexString())
      ? { episodeTitle: episodeTitles.get(row.episodeId.toHexString()) }
      : {}),
    podcastId: row.podcastId.toHexString(),
    ...(podcastTitles.has(row.podcastId.toHexString())
      ? { podcastTitle: podcastTitles.get(row.podcastId.toHexString()) }
      : {}),
    chunkIndex: row.chunkIndex,
    text: row.text,
    score: Number(row.score.toFixed(4)),
    ...(row.startSeconds !== undefined ? { startSeconds: row.startSeconds } : {}),
    ...(row.endSeconds !== undefined ? { endSeconds: row.endSeconds } : {}),
    ...(row.startTimestamp ? { startTimestamp: row.startTimestamp } : {}),
    ...(row.endTimestamp ? { endTimestamp: row.endTimestamp } : {}),
    ...(row.speaker ? { speaker: row.speaker } : {}),
    embeddingModel: row.embeddingModel,
  }));
}

import type { Db } from "mongodb";

import {
  buildVectorSearchIndexDefinition,
  MONGODB_COLLECTIONS,
  VECTOR_SEARCH_CONFIG,
} from "@/lib/db/collections";

interface IndexInitState {
  promise: Promise<void> | null;
  dbName: string | null;
}

declare global {
  var __castcraftIndexInitState: IndexInitState | undefined;
}

function getIndexState(): IndexInitState {
  if (!globalThis.__castcraftIndexInitState) {
    globalThis.__castcraftIndexInitState = { promise: null, dbName: null };
  }
  return globalThis.__castcraftIndexInitState;
}

/**
 * Ensures required standard indexes exist on all collections including `transcript_chunks`.
 * Runs idempotently once per process per database name (resets if initialization fails).
 */
export function ensureDatabaseIndexes(db: Db): Promise<void> {
  const state = getIndexState();

  if (state.promise && state.dbName === db.databaseName) {
    return state.promise;
  }

  const initPromise = Promise.all([
    db.collection(MONGODB_COLLECTIONS.users).createIndexes([
      {
        key: { email: 1 },
        name: "users_email_unique",
        unique: true,
      },
    ]),
    db.collection(MONGODB_COLLECTIONS.sessions).createIndexes([
      {
        key: { tokenHash: 1 },
        name: "sessions_token_hash_unique",
        unique: true,
      },
      {
        key: { expiresAt: 1 },
        name: "sessions_expires_ttl",
        expireAfterSeconds: 0,
      },
      {
        key: { userId: 1 },
        name: "sessions_user_id",
      },
    ]),
    db.collection(MONGODB_COLLECTIONS.podcasts).createIndexes([
      { key: { createdAt: -1 }, name: "podcasts_created_desc" },
      {
        key: { ownerId: 1, createdAt: -1 },
        name: "podcasts_owner_created_desc",
        sparse: true,
      },
    ]),
    db.collection(MONGODB_COLLECTIONS.episodes).createIndexes([
      {
        key: { podcastId: 1, createdAt: -1 },
        name: "episodes_podcast_created_desc",
      },
      { key: { status: 1, updatedAt: -1 }, name: "episodes_status_updated" },
      {
        key: { ownerId: 1, podcastId: 1 },
        name: "episodes_owner_podcast",
        sparse: true,
      },
    ]),
    db.collection(MONGODB_COLLECTIONS.transcripts).createIndexes([
      {
        key: { episodeId: 1 },
        name: "transcripts_episode_unique",
        unique: true,
      },
      {
        key: { podcastId: 1, updatedAt: -1 },
        name: "transcripts_podcast_updated_desc",
      },
      {
        key: { ownerId: 1, updatedAt: -1 },
        name: "transcripts_owner_updated_desc",
        sparse: true,
      },
    ]),
    db.collection(MONGODB_COLLECTIONS.transcriptChunks).createIndexes([
      {
        key: { chunkId: 1 },
        name: "chunks_chunk_id_unique",
        unique: true,
      },
      {
        key: { episodeId: 1, chunkIndex: 1 },
        name: "chunks_episode_index_unique",
        unique: true,
      },
      {
        key: { podcastId: 1, episodeId: 1 },
        name: "chunks_podcast_episode",
      },
      {
        key: { transcriptId: 1, contentHash: 1 },
        name: "chunks_transcript_hash",
      },
      {
        key: { ownerId: 1, podcastId: 1 },
        name: "chunks_owner_podcast",
        sparse: true,
      },
    ]),
    db.collection(MONGODB_COLLECTIONS.generatedAssets).createIndexes([
      {
        key: { episodeId: 1, generationType: 1, createdAt: -1 },
        name: "assets_episode_type_created_desc",
      },
      {
        key: { podcastId: 1, createdAt: -1 },
        name: "assets_podcast_created_desc",
      },
      {
        key: { ownerId: 1, createdAt: -1 },
        name: "assets_owner_created_desc",
        sparse: true,
      },
    ]),
  ])
    .then(() => undefined)
    .catch((error: unknown) => {
      if (state.promise === initPromise) {
        state.promise = null;
        state.dbName = null;
      }
      throw error;
    });

  state.promise = initPromise;
  state.dbName = db.databaseName;

  return initPromise;
}

export interface VectorSearchIndexStatus {
  indexName: string;
  collection: string;
  exists: boolean;
  queryable: boolean;
  status: string;
  dimensions: number;
  similarity: string;
}

/**
 * Inspects the Atlas Vector Search index status on `transcript_chunks`.
 */
export async function getAtlasVectorSearchIndexStatus(
  db: Db,
  indexName: string = VECTOR_SEARCH_CONFIG.defaultIndexName,
  dimensions: number = VECTOR_SEARCH_CONFIG.dimensions
): Promise<VectorSearchIndexStatus> {
  const collection = db.collection(MONGODB_COLLECTIONS.transcriptChunks);
  const indexes = await collection.listSearchIndexes(indexName).toArray();
  const match = indexes[0] as
    | { name?: string; status?: string; queryable?: boolean }
    | undefined;

  return {
    indexName,
    collection: MONGODB_COLLECTIONS.transcriptChunks,
    exists: Boolean(match),
    queryable: Boolean(match?.queryable),
    status: match?.status ?? "MISSING",
    dimensions,
    similarity: VECTOR_SEARCH_CONFIG.similarityMetric,
  };
}

/**
 * Creates the MongoDB Atlas Vector Search index if it does not already exist.
 * Safe to call repeatedly — returns current status when already created.
 */
export async function ensureAtlasVectorSearchIndex(
  db: Db,
  indexName: string = VECTOR_SEARCH_CONFIG.defaultIndexName,
  dimensions: number = VECTOR_SEARCH_CONFIG.dimensions
): Promise<{ created: boolean; status: VectorSearchIndexStatus }> {
  const existing = await getAtlasVectorSearchIndexStatus(
    db,
    indexName,
    dimensions
  );
  if (existing.exists) {
    return { created: false, status: existing };
  }

  const collection = db.collection(MONGODB_COLLECTIONS.transcriptChunks);
  // Ensure collection exists before creating a search index on MongoDB Atlas.
  const cols = await db
    .listCollections({ name: MONGODB_COLLECTIONS.transcriptChunks })
    .toArray();
  if (cols.length === 0) {
    await db.createCollection(MONGODB_COLLECTIONS.transcriptChunks);
  }

  await collection.createSearchIndex({
    name: indexName,
    type: "vectorSearch",
    definition: buildVectorSearchIndexDefinition(dimensions),
  });

  const status = await getAtlasVectorSearchIndexStatus(db, indexName, dimensions);
  return { created: true, status };
}

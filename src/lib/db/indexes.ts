import type { Db } from "mongodb";

import { MONGODB_COLLECTIONS } from "@/lib/db/collections";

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
 * Ensures required indexes exist on core Phase 3 collections.
 * Runs idempotently once per process per database name (resets if initialization fails).
 * Vector search indexes for embeddings are intentionally deferred.
 */
export function ensureDatabaseIndexes(db: Db): Promise<void> {
  const state = getIndexState();

  if (state.promise && state.dbName === db.databaseName) {
    return state.promise;
  }

  const initPromise = Promise.all([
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

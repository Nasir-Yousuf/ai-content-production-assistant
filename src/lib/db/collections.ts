/**
 * Canonical MongoDB collection names and Vector Search index identifiers.
 * Shared across server modules and reference views.
 */
export const MONGODB_COLLECTIONS = {
  users: "users",
  sessions: "sessions",
  podcasts: "podcasts",
  episodes: "episodes",
  transcripts: "transcripts",
  transcriptChunks: "transcript_chunks",
  generatedAssets: "generated_assets",
} as const;

export const VECTOR_SEARCH_CONFIG = {
  collection: MONGODB_COLLECTIONS.transcriptChunks,
  defaultIndexName: "transcript_vector_index",
  embeddingField: "embedding",
  similarityMetric: "cosine",
  dimensions: 768,
} as const;

/**
 * MongoDB Atlas Vector Search index definition for `transcript_chunks`.
 * Includes `ownerId` pre-filter for strict multi-tenant isolation alongside
 * `podcastId` and `episodeId`.
 */
export function buildVectorSearchIndexDefinition(
  dimensions: number = VECTOR_SEARCH_CONFIG.dimensions
) {
  return {
    fields: [
      {
        type: "vector" as const,
        path: VECTOR_SEARCH_CONFIG.embeddingField,
        numDimensions: dimensions,
        similarity: VECTOR_SEARCH_CONFIG.similarityMetric,
      },
      {
        type: "filter" as const,
        path: "ownerId",
      },
      {
        type: "filter" as const,
        path: "podcastId",
      },
      {
        type: "filter" as const,
        path: "episodeId",
      },
    ],
  };
}

export type CollectionName =
  (typeof MONGODB_COLLECTIONS)[keyof typeof MONGODB_COLLECTIONS];

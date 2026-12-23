/**
 * Canonical MongoDB collection names and Vector Search index identifiers.
 * Shared across server modules and reference views.
 */
export const MONGODB_COLLECTIONS = {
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

export type CollectionName =
  (typeof MONGODB_COLLECTIONS)[keyof typeof MONGODB_COLLECTIONS];

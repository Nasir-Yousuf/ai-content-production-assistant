import "server-only";

export const GEMINI_DEFAULTS = {
  /** Primary text model for podcast content transformation (Phase 2). */
  generationModel: "gemini-2.5-flash",
  /** Embedding model reserved for transcript vector indexing (Phase 2). */
  embeddingModel: "text-embedding-004",
  /** Default vector dimensions for text-embedding-004. */
  embeddingDimensions: 768,
} as const;

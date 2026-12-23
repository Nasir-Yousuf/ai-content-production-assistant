import "server-only";

export const GEMINI_DEFAULTS = {
  /** Primary text generation model (verified active against Gemini API). */
  generationModel: "gemini-3.5-flash-lite",
  /** Current Google text embedding model (text-embedding-004 was shut down Jan 14, 2026). */
  embeddingModel: "gemini-embedding-001",
  /** Matryoshka truncated dimensions (default native is 3072; 768 saves Atlas storage). */
  embeddingDimensions: 768,
} as const;

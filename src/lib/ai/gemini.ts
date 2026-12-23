import "server-only";

import { GoogleGenAI } from "@google/genai";

import { getServerEnv } from "@/lib/config/env";

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

/**
 * Checks whether the Gemini API key is present in the server environment.
 */
export function isGeminiConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.GEMINI_API_KEY);
}

/**
 * Returns a lazily initialized server-side GoogleGenAI client.
 *
 * Phase 1 note: This module only prepares the official SDK client boundary.
 * Content generation and embedding workflows are intentionally deferred to Phase 2.
 */
export function getGeminiClient(): GoogleGenAI {
  const env = getServerEnv();

  if (!env.GEMINI_API_KEY) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it to .env.local before invoking Gemini."
    );
  }

  if (cachedClient && cachedApiKey === env.GEMINI_API_KEY) {
    return cachedClient;
  }

  cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  cachedApiKey = env.GEMINI_API_KEY;
  return cachedClient;
}

/**
 * Returns the configured Gemini model identifiers from the environment.
 */
export function getGeminiModelConfig(): {
  generationModel: string;
  embeddingModel: string;
} {
  const env = getServerEnv();
  return {
    generationModel: env.GEMINI_MODEL,
    embeddingModel: env.GEMINI_EMBEDDING_MODEL,
  };
}

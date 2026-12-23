import "server-only";

import { z } from "zod";

const serverEnvSchema = z.object({
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z.string().trim().min(1).default("gemini-3.5-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z
    .string()
    .trim()
    .min(1)
    .default("gemini-embedding-001"),
  GEMINI_EMBEDDING_DIMENSIONS: z.coerce
    .number()
    .int()
    .min(128)
    .max(3072)
    .default(768),
  MONGODB_URI: z.string().trim().optional(),
  MONGODB_DB_NAME: z.string().trim().min(1).default("castcraft"),
  MONGODB_VECTOR_INDEX_NAME: z
    .string()
    .trim()
    .min(1)
    .default("transcript_vector_index"),
  AUTH_SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  ADMIN_EMAILS: z.string().trim().optional(),
  NEXT_PUBLIC_APP_URL: z
    .string()
    .trim()
    .url()
    .default("http://localhost:3000"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Parses and normalizes server environment variables.
 * Empty strings are coerced to undefined so blank entries in .env files
 * are treated as unconfigured rather than invalid URLs or keys.
 */
export function getServerEnv(): ServerEnv {
  const normalized = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL || undefined,
    GEMINI_EMBEDDING_MODEL: process.env.GEMINI_EMBEDDING_MODEL || undefined,
    GEMINI_EMBEDDING_DIMENSIONS:
      process.env.GEMINI_EMBEDDING_DIMENSIONS || undefined,
    MONGODB_URI: process.env.MONGODB_URI || undefined,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME || undefined,
    MONGODB_VECTOR_INDEX_NAME:
      process.env.MONGODB_VECTOR_INDEX_NAME || undefined,
    AUTH_SESSION_TTL_DAYS: process.env.AUTH_SESSION_TTL_DAYS || undefined,
    ADMIN_EMAILS: process.env.ADMIN_EMAILS || undefined,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
    NODE_ENV: process.env.NODE_ENV || undefined,
  };

  const parsed = serverEnvSchema.safeParse(normalized);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${issues}`);
  }

  return parsed.data;
}

export interface IntegrationReadiness {
  gemini: {
    configured: boolean;
    model: string;
    embeddingModel: string;
    embeddingDimensions: number;
  };
  mongodb: {
    configured: boolean;
    databaseName: string;
    vectorIndexName: string;
  };
  appUrl: string;
}

/**
 * Returns safe boolean readiness flags for server integrations.
 * Never returns API keys, connection strings, or other secret values.
 */
export function getIntegrationReadiness(): IntegrationReadiness {
  const env = getServerEnv();

  return {
    gemini: {
      configured: Boolean(env.GEMINI_API_KEY),
      model: env.GEMINI_MODEL,
      embeddingModel: env.GEMINI_EMBEDDING_MODEL,
      embeddingDimensions: env.GEMINI_EMBEDDING_DIMENSIONS,
    },
    mongodb: {
      configured: Boolean(env.MONGODB_URI),
      databaseName: env.MONGODB_DB_NAME,
      vectorIndexName: env.MONGODB_VECTOR_INDEX_NAME,
    },
    appUrl: env.NEXT_PUBLIC_APP_URL,
  };
}

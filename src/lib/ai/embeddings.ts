import "server-only";

import type { GoogleGenAI } from "@google/genai";

import { GEMINI_DEFAULTS } from "@/lib/ai/config";
import {
  classifyGeminiError,
  createNotConfiguredError,
  GeminiServiceError,
} from "@/lib/ai/errors";
import { getGeminiClient, isGeminiConfigured } from "@/lib/ai/gemini";
import { getServerEnv } from "@/lib/config/env";

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export type GeminiEmbedModelsClient = Pick<GoogleGenAI["models"], "embedContent">;

export interface EmbedTextOptions {
  model?: string;
  dimensions?: number;
  taskType?: EmbeddingTaskType;
  timeoutMs?: number;
  maxRetries?: number;
  baseRetryDelayMs?: number;
  batchSize?: number;
  signal?: AbortSignal;
  modelsClient?: GeminiEmbedModelsClient;
}

const DEFAULT_EMBED_TIMEOUT_MS = 30_000;
const DEFAULT_EMBED_MAX_RETRIES = 2;
const DEFAULT_EMBED_RETRY_DELAY_MS = 400;
const DEFAULT_EMBED_BATCH_SIZE = 16;

/**
 * L2-normalizes an embedding vector so its Euclidean norm equals 1.
 *
 * Verified live with `gemini-embedding-001` at `outputDimensionality: 768`:
 * truncated Matryoshka vectors have norm < 1 (e.g. ~0.58), so explicit L2
 * normalization ensures accurate cosine and dot-product ranking.
 */
export function l2Normalize(values: readonly number[]): number[] {
  let sumOfSquares = 0;
  for (let i = 0; i < values.length; i += 1) {
    sumOfSquares += values[i] * values[i];
  }
  const magnitude = Math.sqrt(sumOfSquares);
  if (!Number.isFinite(magnitude) || magnitude === 0) {
    throw new GeminiServiceError({
      code: "INVALID_RESPONSE",
      status: 502,
      message: "Embedding model returned a zero or invalid vector.",
      retryable: false,
    });
  }
  return values.map((v) => v / magnitude);
}

/**
 * Computes cosine similarity between two equal-length numeric vectors.
 */
export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[]
): number {
  if (a.length !== b.length || a.length === 0) {
    throw new Error("Vectors must be non-empty and have equal length.");
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function getGeminiEmbeddingConfig(): {
  model: string;
  dimensions: number;
} {
  const env = getServerEnv();
  return {
    model: env.GEMINI_EMBEDDING_MODEL || GEMINI_DEFAULTS.embeddingModel,
    dimensions:
      env.GEMINI_EMBEDDING_DIMENSIONS || GEMINI_DEFAULTS.embeddingDimensions,
  };
}

function resolveEmbedClient(options?: EmbedTextOptions): {
  models: GeminiEmbedModelsClient;
  model: string;
  dimensions: number;
} {
  if (options?.modelsClient) {
    return {
      models: options.modelsClient,
      model: options.model ?? GEMINI_DEFAULTS.embeddingModel,
      dimensions: options.dimensions ?? GEMINI_DEFAULTS.embeddingDimensions,
    };
  }

  if (!isGeminiConfigured()) {
    throw createNotConfiguredError();
  }

  const config = getGeminiEmbeddingConfig();
  return {
    models: getGeminiClient().models,
    model: options?.model ?? config.model,
    dimensions: options?.dimensions ?? config.dimensions,
  };
}

function validateVector(
  values: number[] | undefined,
  expectedDimensions: number
): number[] {
  if (!Array.isArray(values) || values.length === 0) {
    throw new GeminiServiceError({
      code: "INVALID_RESPONSE",
      status: 502,
      message: "Gemini returned an empty embedding vector.",
      retryable: false,
    });
  }

  if (values.length !== expectedDimensions) {
    throw new GeminiServiceError({
      code: "INVALID_RESPONSE",
      status: 502,
      message: `Embedding dimension mismatch: expected ${expectedDimensions}, received ${values.length}.`,
      retryable: false,
    });
  }

  for (let i = 0; i < values.length; i += 1) {
    if (!Number.isFinite(values[i])) {
      throw new GeminiServiceError({
        code: "INVALID_RESPONSE",
        status: 502,
        message: "Embedding vector contains non-finite values.",
        retryable: false,
      });
    }
  }

  return l2Normalize(values);
}

async function embedBatchWithRetry(
  models: GeminiEmbedModelsClient,
  texts: string[],
  params: {
    model: string;
    dimensions: number;
    taskType: EmbeddingTaskType;
    timeoutMs: number;
    maxRetries: number;
    baseRetryDelayMs: number;
    signal?: AbortSignal;
  }
): Promise<number[][]> {
  for (let attempt = 0; attempt <= params.maxRetries; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error("Embedding request timed out"));
    }, params.timeoutMs);

    const onExternalAbort = () => {
      controller.abort(params.signal?.reason ?? new Error("Client aborted"));
    };

    if (params.signal) {
      if (params.signal.aborted) {
        onExternalAbort();
      } else {
        params.signal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    try {
      const response = await models.embedContent({
        model: params.model,
        contents: texts,
        config: {
          outputDimensionality: params.dimensions,
          taskType: params.taskType,
          abortSignal: controller.signal,
        },
      });

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== texts.length) {
        throw new GeminiServiceError({
          code: "INVALID_RESPONSE",
          status: 502,
          message: `Embedding count mismatch: sent ${texts.length} texts, received ${embeddings.length} embeddings.`,
          retryable: false,
        });
      }

      return embeddings.map((item) =>
        validateVector(item.values, params.dimensions)
      );
    } catch (error) {
      const classified = classifyGeminiError(error, {
        timedOut,
        externalAborted: Boolean(params.signal?.aborted),
      });

      if (
        !classified.retryable ||
        attempt >= params.maxRetries ||
        params.signal?.aborted
      ) {
        throw classified;
      }

      const jitter = Math.floor(
        Math.random() * Math.max(1, params.baseRetryDelayMs * 0.25)
      );
      const delay = Math.min(
        params.baseRetryDelayMs * 2 ** attempt + jitter,
        6_000
      );
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
    } finally {
      clearTimeout(timer);
      params.signal?.removeEventListener("abort", onExternalAbort);
    }
  }

  throw new GeminiServiceError({
    code: "PROVIDER_ERROR",
    status: 502,
    message: "Failed to generate embeddings after retrying.",
    retryable: false,
  });
}

/**
 * Generates L2-normalized document embeddings for an array of transcript chunks.
 */
export async function embedDocumentTexts(
  texts: string[],
  options?: EmbedTextOptions
): Promise<{
  vectors: number[][];
  model: string;
  dimensions: number;
}> {
  if (texts.length === 0) {
    const config = resolveEmbedClient(options);
    return {
      vectors: [],
      model: config.model,
      dimensions: config.dimensions,
    };
  }

  const { models, model, dimensions } = resolveEmbedClient(options);
  const taskType = options?.taskType ?? "RETRIEVAL_DOCUMENT";
  const timeoutMs = options?.timeoutMs ?? DEFAULT_EMBED_TIMEOUT_MS;
  const maxRetries = options?.maxRetries ?? DEFAULT_EMBED_MAX_RETRIES;
  const baseRetryDelayMs =
    options?.baseRetryDelayMs ?? DEFAULT_EMBED_RETRY_DELAY_MS;
  const batchSize = Math.max(1, options?.batchSize ?? DEFAULT_EMBED_BATCH_SIZE);

  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += batchSize) {
    const batch = texts.slice(start, start + batchSize);
    const batchVectors = await embedBatchWithRetry(models, batch, {
      model,
      dimensions,
      taskType,
      timeoutMs,
      maxRetries,
      baseRetryDelayMs,
      signal: options?.signal,
    });
    vectors.push(...batchVectors);
  }

  return { vectors, model, dimensions };
}

/**
 * Generates a single L2-normalized query embedding tuned for semantic retrieval.
 */
export async function embedSearchQuery(
  query: string,
  options?: EmbedTextOptions
): Promise<{
  vector: number[];
  model: string;
  dimensions: number;
}> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new GeminiServiceError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Search query cannot be empty.",
      retryable: false,
    });
  }

  const { vectors, model, dimensions } = await embedDocumentTexts([trimmed], {
    ...options,
    taskType: "RETRIEVAL_QUERY",
    batchSize: 1,
  });

  return {
    vector: vectors[0],
    model,
    dimensions,
  };
}

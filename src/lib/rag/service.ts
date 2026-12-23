import "server-only";

import type { GenerateContentResponse, GoogleGenAI } from "@google/genai";
import type { Db } from "mongodb";

import { embedSearchQuery, type EmbedTextOptions } from "@/lib/ai/embeddings";
import {
  classifyGeminiError,
  createNotConfiguredError,
  GeminiServiceError,
} from "@/lib/ai/errors";
import {
  getGeminiClient,
  getGeminiModelConfig,
  isGeminiConfigured,
} from "@/lib/ai/gemini";
import { getServerEnv } from "@/lib/config/env";
import type { SearchResultDto } from "@/lib/db/models";
import {
  searchTranscriptChunksByVector,
  type VectorSearchQueryOptions,
} from "@/lib/db/repositories/chunks";
import {
  buildRetrievalQuery,
  selectEvidenceChunks,
  trimConversationHistory,
} from "@/lib/rag/context";
import {
  buildRagUserPrompt,
  INSUFFICIENT_EVIDENCE_MESSAGE,
  RAG_SYSTEM_INSTRUCTION,
} from "@/lib/rag/prompts";
import {
  ragQueryRequestSchema,
  type RagAnswerPayload,
  type RagContextStats,
  type RagQueryRequest,
  type RagStreamEvent,
} from "@/lib/validation/rag";

const DEFAULT_RAG_TIMEOUT_MS = 45_000;
const DEFAULT_RAG_MAX_RETRIES = 1;
const DEFAULT_RAG_RETRY_DELAY_MS = 400;

export type RagModelsClient = Pick<
  GoogleGenAI["models"],
  "generateContentStream"
>;

export interface RagServiceOptions {
  db?: Db;
  ownerId?: string;
  model?: string;
  vectorIndexName?: string;
  timeoutMs?: number;
  maxRetries?: number;
  baseRetryDelayMs?: number;
  signal?: AbortSignal;
  embedOptions?: EmbedTextOptions;
  embedFn?: (query: string) => Promise<{ vector: number[]; model: string }>;
  searchFn?: (
    queryVector: number[],
    opts: VectorSearchQueryOptions
  ) => Promise<SearchResultDto[]>;
  modelsClient?: RagModelsClient;
}

const INSUFFICIENT_EVIDENCE_PHRASES = [
  "don't have enough evidence",
  "do not have enough evidence",
  "don't have enough supporting evidence",
  "do not have enough supporting evidence",
  "not enough information in the retrieved",
  "no evidence in the provided",
  "transcripts do not mention",
];

function detectInsufficientEvidenceAnswer(text: string): boolean {
  const lower = text.toLowerCase();
  return INSUFFICIENT_EVIDENCE_PHRASES.some((phrase) => lower.includes(phrase));
}

function validateRagInput(rawInput: unknown): RagQueryRequest {
  const parsed = ragQueryRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "request"}: ${issue.message}`
    );
    throw new GeminiServiceError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Please check your question and search parameters.",
      retryable: false,
      issues,
    });
  }
  return parsed.data;
}

function resolveRagModel(options?: RagServiceOptions): {
  models: RagModelsClient;
  model: string;
} {
  if (options?.modelsClient) {
    return {
      models: options.modelsClient,
      model: options.model ?? getGeminiModelConfig().generationModel,
    };
  }

  if (!isGeminiConfigured()) {
    throw createNotConfiguredError();
  }

  return {
    models: getGeminiClient().models,
    model: options?.model ?? getGeminiModelConfig().generationModel,
  };
}

/**
 * Full streaming RAG pipeline:
 * 1. Validates question, scope, and history.
 * 2. Builds context-aware retrieval query for follow-ups.
 * 3. Embeds query (`RETRIEVAL_QUERY`) and searches MongoDB Atlas `$vectorSearch`.
 * 4. Filters low-score chunks, deduplicates overlaps, caps context size.
 * 5. Returns honest insufficient-evidence reply without calling generation if no chunks qualify.
 * 6. Streams grounded answer from Gemini with inline `[N]` citations and prompt-injection guards.
 */
export async function* runRagQueryStream(
  rawInput: unknown,
  options?: RagServiceOptions
): AsyncGenerator<RagStreamEvent, void, unknown> {
  let request: RagQueryRequest;
  try {
    request = validateRagInput(rawInput);
  } catch (error) {
    const classified = classifyGeminiError(error);
    yield {
      type: "error",
      code: classified.code,
      message: classified.message,
      retryable: false,
    };
    return;
  }

  const trimmedHistory = trimConversationHistory(request.history);
  const retrievalQuery = buildRetrievalQuery(request.question, trimmedHistory);

  let model: string;
  let models: RagModelsClient;
  try {
    const resolved = resolveRagModel(options);
    model = resolved.model;
    models = resolved.models;
  } catch (error) {
    const classified = classifyGeminiError(error);
    yield {
      type: "error",
      code: classified.code,
      message: classified.message,
      retryable: classified.retryable,
      ...(classified.setupGuide ? { setupGuide: classified.setupGuide } : {}),
    };
    return;
  }

  yield {
    type: "start",
    model,
    scope: {
      ...(request.podcastId ? { podcastId: request.podcastId } : {}),
      ...(request.episodeId ? { episodeId: request.episodeId } : {}),
    },
  };

  // Step 4–5: Embed question and retrieve candidate chunks from Atlas Vector Search
  let retrievedChunks: SearchResultDto[];
  try {
    const embedding = options?.embedFn
      ? await options.embedFn(retrievalQuery)
      : await embedSearchQuery(retrievalQuery, {
          ...options?.embedOptions,
          signal: options?.signal,
        });

    const searchOpts: VectorSearchQueryOptions = {
      vectorIndexName:
        options?.vectorIndexName ?? getServerEnv().MONGODB_VECTOR_INDEX_NAME,
      ownerId: options?.ownerId,
      podcastId: request.podcastId,
      episodeId: request.episodeId,
      limit: Math.min(request.limit * 2, 20), // Over-fetch slightly so deduplication leaves enough hits
      minScore: request.minScore,
    };

    retrievedChunks = options?.searchFn
      ? await options.searchFn(embedding.vector, searchOpts)
      : await searchTranscriptChunksByVector(
          embedding.vector,
          searchOpts,
          options?.db
        );
  } catch (error) {
    const classified = classifyGeminiError(error, {
      externalAborted: Boolean(options?.signal?.aborted),
    });
    const message =
      error instanceof Error &&
      (error.name === "DatabaseError" || error.name === "GeminiServiceError")
        ? classified.message
        : "Failed to retrieve transcript evidence. Verify MongoDB Atlas Vector Search and try again.";
    yield {
      type: "error",
      code: classified.code,
      message,
      retryable: classified.retryable,
      ...(classified.setupGuide ? { setupGuide: classified.setupGuide } : {}),
    };
    return;
  }

  // Step 6–7: Filter, deduplicate, cap context budget, assign [1]..[N] citations
  const { sources, stats } = selectEvidenceChunks(retrievedChunks, {
    maxChunks: request.limit,
    minScore: request.minScore,
  });

  const contextStats: RagContextStats = {
    ...stats,
    historyMessagesUsed: trimmedHistory.length,
  };

  // Fast honest exit: never hallucinate when no relevant transcript evidence exists.
  if (sources.length === 0) {
    yield {
      type: "sources",
      sources: [],
      insufficientEvidence: true,
      contextStats,
    };
    yield {
      type: "done",
      answer: INSUFFICIENT_EVIDENCE_MESSAGE,
      sources: [],
      insufficientEvidence: true,
      model,
      generatedAt: new Date().toISOString(),
      contextStats,
    };
    return;
  }

  yield {
    type: "sources",
    sources,
    insufficientEvidence: false,
    contextStats,
  };

  // Step 8–9: Generate grounded answer with streaming
  const prompt = buildRagUserPrompt({
    question: request.question,
    sources,
    history: trimmedHistory,
  });

  const timeoutMs = options?.timeoutMs ?? DEFAULT_RAG_TIMEOUT_MS;
  const maxRetries = options?.maxRetries ?? DEFAULT_RAG_MAX_RETRIES;
  const baseRetryDelayMs =
    options?.baseRetryDelayMs ?? DEFAULT_RAG_RETRY_DELAY_MS;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;
    let emittedChunk = false;
    let accumulated = "";
    let lastChunk: GenerateContentResponse | undefined;

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error("RAG generation timed out"));
    }, timeoutMs);

    const onExternalAbort = () => {
      controller.abort(options?.signal?.reason ?? new Error("Client aborted"));
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        onExternalAbort();
      } else {
        options.signal.addEventListener("abort", onExternalAbort, {
          once: true,
        });
      }
    }

    try {
      const stream = await models.generateContentStream({
        model,
        contents: prompt,
        config: {
          systemInstruction: RAG_SYSTEM_INSTRUCTION,
          temperature: 0.15,
          maxOutputTokens: 1200,
          abortSignal: controller.signal,
        },
      });

      for await (const chunk of stream) {
        lastChunk = chunk;
        const text = chunk.text ?? "";
        if (text.length > 0) {
          emittedChunk = true;
          accumulated += text;
          yield { type: "chunk", text };
        }
      }

      const finalAnswer = accumulated.trim() || INSUFFICIENT_EVIDENCE_MESSAGE;
      const usageMeta = lastChunk?.usageMetadata;

      yield {
        type: "done",
        answer: finalAnswer,
        sources,
        insufficientEvidence:
          accumulated.trim().length === 0 ||
          detectInsufficientEvidenceAnswer(finalAnswer),
        model,
        generatedAt: new Date().toISOString(),
        ...(usageMeta
          ? {
              usage: {
                promptTokens: usageMeta.promptTokenCount,
                candidatesTokens: usageMeta.candidatesTokenCount,
                totalTokens: usageMeta.totalTokenCount,
              },
            }
          : {}),
        contextStats,
      };
      return;
    } catch (error) {
      const classified = classifyGeminiError(error, {
        timedOut,
        externalAborted: Boolean(options?.signal?.aborted),
      });

      const canRetry =
        !emittedChunk &&
        classified.retryable &&
        attempt < maxRetries &&
        !options?.signal?.aborted;

      if (canRetry) {
        await new Promise<void>((resolve) =>
          setTimeout(resolve, baseRetryDelayMs * 2 ** attempt)
        );
        continue;
      }

      yield {
        type: "error",
        code: classified.code,
        message: classified.message,
        retryable: classified.retryable,
        ...(classified.setupGuide ? { setupGuide: classified.setupGuide } : {}),
      };
      return;
    } finally {
      clearTimeout(timer);
      options?.signal?.removeEventListener("abort", onExternalAbort);
    }
  }
}

/**
 * Non-streaming convenience wrapper returning the final grounded answer & citations.
 */
export async function runRagQuery(
  rawInput: unknown,
  options?: RagServiceOptions
): Promise<RagAnswerPayload> {
  let finalPayload: RagAnswerPayload | null = null;
  for await (const event of runRagQueryStream(rawInput, options)) {
    if (event.type === "error") {
      throw new GeminiServiceError({
        code: event.code as GeminiServiceError["code"],
        status: event.code === "NOT_CONFIGURED" ? 503 : event.code === "INVALID_INPUT" ? 400 : 502,
        message: event.message,
        retryable: event.retryable,
        setupGuide: event.setupGuide,
      });
    }
    if (event.type === "done") {
      finalPayload = {
        answer: event.answer,
        sources: event.sources,
        insufficientEvidence: event.insufficientEvidence,
        model: event.model,
        generatedAt: event.generatedAt,
        usage: event.usage,
        contextStats: event.contextStats,
      };
    }
  }

  if (!finalPayload) {
    throw new GeminiServiceError({
      code: "INVALID_RESPONSE",
      status: 502,
      message: "RAG pipeline ended without producing a response.",
      retryable: true,
    });
  }

  return finalPayload;
}

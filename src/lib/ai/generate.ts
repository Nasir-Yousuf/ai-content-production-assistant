import "server-only";

import type { GenerateContentResponse, GoogleGenAI } from "@google/genai";
import { z } from "zod";

import {
  classifyGeminiError,
  createNotConfiguredError,
  GeminiServiceError,
} from "@/lib/ai/errors";
import { getGeminiClient, getGeminiModelConfig, isGeminiConfigured } from "@/lib/ai/gemini";
import {
  buildSystemInstruction,
  buildUserPrompt,
  TASK_PROMPT_TEMPLATES,
} from "@/lib/ai/prompts";
import { zodToGeminiJsonSchema } from "@/lib/ai/schema";
import {
  transcriptGenerationRequestSchema,
  type GenerationOutputMap,
  type GenerationStreamEvent,
  type GenerationSuccessPayload,
  type GenerationTaskType,
  type GenerationTokenUsage,
  type TranscriptGenerationRequest,
} from "@/lib/validation/content";

export const DEFAULT_TIMEOUT_MS = 45_000;
export const DEFAULT_MAX_RETRIES = 2;
export const DEFAULT_BASE_RETRY_DELAY_MS = 400;

export type GeminiModelsClient = Pick<GoogleGenAI["models"], "generateContent" | "generateContentStream">;

export interface GeminiGenerationOptions {
  /** Override the configured GEMINI_MODEL (primarily for testing). */
  model?: string;
  /** Per-attempt timeout in milliseconds. */
  timeoutMs?: number;
  /** Max retries for transient errors (429 / 5xx / transient network). */
  maxRetries?: number;
  /** Base delay for exponential backoff in milliseconds. */
  baseRetryDelayMs?: number;
  /** External AbortSignal (e.g., request.signal when client disconnects). */
  signal?: AbortSignal;
  /** Dependency-injected SDK models client (for isolated unit/integration tests). */
  modelsClient?: GeminiModelsClient;
}

const BLOCKED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
]);

function extractUsage(
  response: GenerateContentResponse | undefined
): GenerationTokenUsage | undefined {
  const meta = response?.usageMetadata;
  if (!meta) return undefined;
  return {
    promptTokens: meta.promptTokenCount,
    candidatesTokens: meta.candidatesTokenCount,
    totalTokens: meta.totalTokenCount,
  };
}

function checkBlockedFinishReason(response: GenerateContentResponse): void {
  const blockReason = response.promptFeedback?.blockReason;
  if (blockReason) {
    throw new GeminiServiceError({
      code: "BLOCKED_CONTENT",
      status: 422,
      message:
        "Gemini could not process this transcript because it triggered a safety filter.",
      retryable: false,
    });
  }

  const finishReason = response.candidates?.[0]?.finishReason;
  if (finishReason && BLOCKED_FINISH_REASONS.has(finishReason)) {
    throw new GeminiServiceError({
      code: "BLOCKED_CONTENT",
      status: 422,
      message:
        "Gemini halted generation because the output triggered a content policy filter.",
      retryable: false,
    });
  }
}

function stripMarkdownCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fencedMatch ? fencedMatch[1].trim() : trimmed;
}

/**
 * Parses model text as JSON and validates it strictly against the task's Zod schema.
 * Handles accidental markdown code fences while rejecting empty or malformed payloads.
 */
export function parseAndValidateModelJson<T>(
  rawText: string,
  schema: z.ZodType<T>
): T {
  const cleaned = stripMarkdownCodeFences(rawText);

  if (!cleaned) {
    throw new GeminiServiceError({
      code: "INVALID_RESPONSE",
      status: 502,
      message: "Gemini returned an empty response. Please try again.",
      retryable: true,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch (error) {
    throw new GeminiServiceError({
      code: "INVALID_RESPONSE",
      status: 502,
      message:
        "Gemini returned malformed JSON that could not be parsed. Please retry.",
      retryable: false,
      cause: error,
    });
  }

  const validated = schema.safeParse(parsedJson);
  if (!validated.success) {
    const issues = validated.error.issues
      .slice(0, 6)
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`);

    throw new GeminiServiceError({
      code: "INVALID_RESPONSE",
      status: 502,
      message:
        "Gemini returned data that did not match the expected output structure.",
      retryable: false,
      issues,
    });
  }

  return validated.data;
}

function validateRequestInput(
  input: unknown
): TranscriptGenerationRequest {
  const parsed = transcriptGenerationRequestSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "request"}: ${issue.message}`
    );
    throw new GeminiServiceError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Please check your transcript and generation settings.",
      retryable: false,
      issues,
    });
  }
  return parsed.data;
}

function resolveModelsClientAndModel(options?: GeminiGenerationOptions): {
  models: GeminiModelsClient;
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

  const client = getGeminiClient();
  const model = options?.model ?? getGeminiModelConfig().generationModel;
  return { models: client.models, model };
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new GeminiServiceError({
        code: "ABORTED",
        status: 499,
        message: "The generation request was canceled.",
        retryable: false,
      }));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new GeminiServiceError({
        code: "ABORTED",
        status: 499,
        message: "The generation request was canceled.",
        retryable: false,
      }));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function computeBackoffDelay(attempt: number, baseDelayMs: number): number {
  const exponential = baseDelayMs * 2 ** attempt;
  const jitter = Math.floor(Math.random() * Math.max(1, baseDelayMs * 0.25));
  return Math.min(exponential + jitter, 8_000);
}

function createAttemptAbortController(
  timeoutMs: number,
  externalSignal?: AbortSignal
) {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("Request timed out"));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason ?? new Error("Client aborted"));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    didExternalAbort: () => Boolean(externalSignal?.aborted),
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

function buildGeminiRequestParams(
  request: TranscriptGenerationRequest,
  model: string,
  signal: AbortSignal
) {
  const template = TASK_PROMPT_TEMPLATES[request.generationType];
  const systemInstruction = buildSystemInstruction(request.generationType);
  const contents = buildUserPrompt(request.generationType, {
    transcript: request.transcript,
    tone: request.tone,
    platforms: request.platforms,
    targetAudience: request.targetAudience,
    additionalInstructions: request.additionalInstructions,
  });

  return {
    template,
    params: {
      model,
      contents,
      config: {
        systemInstruction,
        temperature: template.temperature,
        maxOutputTokens: template.maxOutputTokens,
        responseMimeType: "application/json",
        responseJsonSchema: zodToGeminiJsonSchema(template.outputSchema),
        abortSignal: signal,
      },
    },
  };
}

/**
 * Generates a single structured podcast content deliverable from a transcript
 * using Google Gemini with timeout protection, bounded retries, and Zod validation.
 */
export async function generateStructuredContent<T extends GenerationTaskType>(
  rawInput: unknown,
  options?: GeminiGenerationOptions
): Promise<GenerationSuccessPayload<T>> {
  const request = validateRequestInput(rawInput);
  const { models, model } = resolveModelsClientAndModel(options);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseRetryDelayMs =
    options?.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS;

  let lastError: GeminiServiceError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const attemptControl = createAttemptAbortController(
      timeoutMs,
      options?.signal
    );

    try {
      const { template, params } = buildGeminiRequestParams(
        request,
        model,
        attemptControl.signal
      );

      const response = await models.generateContent(params);
      checkBlockedFinishReason(response);

      const rawText = response.text ?? "";
      const data = parseAndValidateModelJson(
        rawText,
        template.outputSchema as z.ZodType
      ) as GenerationOutputMap[T];

      return {
        generationType: request.generationType as T,
        model,
        generatedAt: new Date().toISOString(),
        usage: extractUsage(response),
        data,
      };
    } catch (error) {
      const classified = classifyGeminiError(error, {
        timedOut: attemptControl.didTimeout(),
        externalAborted: attemptControl.didExternalAbort(),
      });
      lastError = classified;

      if (!classified.retryable || attempt >= maxRetries || attemptControl.didExternalAbort()) {
        throw classified;
      }

      await sleepWithAbort(
        computeBackoffDelay(attempt, baseRetryDelayMs),
        options?.signal
      );
    } finally {
      attemptControl.cleanup();
    }
  }

  throw (
    lastError ??
    new GeminiServiceError({
      code: "PROVIDER_ERROR",
      status: 502,
      message: "Failed to generate content with Gemini.",
      retryable: false,
    })
  );
}

/**
 * Streams raw JSON output deltas from Gemini while preserving structured output guarantees:
 * the final `result` event is emitted ONLY after the full accumulated text passes JSON parsing
 * and Zod schema validation. Retries happen only if a transient failure occurs before the first chunk.
 */
export async function* streamStructuredContent(
  rawInput: unknown,
  options?: GeminiGenerationOptions
): AsyncGenerator<GenerationStreamEvent, void, unknown> {
  const request = validateRequestInput(rawInput);
  const { models, model } = resolveModelsClientAndModel(options);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseRetryDelayMs =
    options?.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS;

  yield {
    type: "start",
    generationType: request.generationType,
    model,
  };

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const attemptControl = createAttemptAbortController(
      timeoutMs,
      options?.signal
    );
    let emittedChunk = false;
    let accumulated = "";
    let lastChunk: GenerateContentResponse | undefined;

    try {
      const { template, params } = buildGeminiRequestParams(
        request,
        model,
        attemptControl.signal
      );

      const stream = await models.generateContentStream(params);

      for await (const chunk of stream) {
        lastChunk = chunk;
        checkBlockedFinishReason(chunk);

        const text = chunk.text ?? "";
        if (text.length > 0) {
          emittedChunk = true;
          accumulated += text;
          yield {
            type: "chunk",
            text,
            totalLength: accumulated.length,
          };
        }
      }

      const data = parseAndValidateModelJson(
        accumulated,
        template.outputSchema as z.ZodType
      ) as GenerationOutputMap[GenerationTaskType];

      yield {
        type: "result",
        generationType: request.generationType,
        model,
        generatedAt: new Date().toISOString(),
        usage: extractUsage(lastChunk),
        data,
      };
      return;
    } catch (error) {
      const classified = classifyGeminiError(error, {
        timedOut: attemptControl.didTimeout(),
        externalAborted: attemptControl.didExternalAbort(),
      });

      const canRetry =
        !emittedChunk &&
        classified.retryable &&
        attempt < maxRetries &&
        !attemptControl.didExternalAbort();

      if (canRetry) {
        await sleepWithAbort(
          computeBackoffDelay(attempt, baseRetryDelayMs),
          options?.signal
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
      attemptControl.cleanup();
    }
  }
}

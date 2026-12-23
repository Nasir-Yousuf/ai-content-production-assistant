import { NextResponse } from "next/server";

import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import {
  classifyGeminiError,
  createNotConfiguredError,
  generateApiRateLimiter,
  generateStructuredContent,
  GeminiServiceError,
  isGeminiConfigured,
  streamStructuredContent,
} from "@/lib/ai";
import {
  GENERATE_REQUEST_MAX_BYTES,
  transcriptGenerationRequestSchema,
  type GenerationStreamEvent,
} from "@/lib/validation";
import { recordAiEvent } from "@/lib/observability/metrics";

function getClientIdentifier(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const firstHop = forwarded.split(",")[0]?.trim();
    if (firstHop) return firstHop;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local-client";
}

function errorResponse(error: GeminiServiceError, extraHeaders?: HeadersInit) {
  const status = error.status >= 400 && error.status <= 599 ? error.status : 500;
  return NextResponse.json(
    { error: error.toPublicPayload() },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...extraHeaders,
      },
    }
  );
}

async function readJsonBodyWithLimit(request: Request): Promise<unknown> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(contentLength) && contentLength > GENERATE_REQUEST_MAX_BYTES) {
      throw new GeminiServiceError({
        code: "PAYLOAD_TOO_LARGE",
        status: 413,
        message: "Request body exceeds the 512 KB maximum limit.",
        retryable: false,
      });
    }
  }

  const rawText = await request.text();
  const byteLength = new TextEncoder().encode(rawText).byteLength;

  if (byteLength > GENERATE_REQUEST_MAX_BYTES) {
    throw new GeminiServiceError({
      code: "PAYLOAD_TOO_LARGE",
      status: 413,
      message: "Request body exceeds the 512 KB maximum limit.",
      retryable: false,
    });
  }

  if (!rawText.trim()) {
    throw new GeminiServiceError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Request body cannot be empty.",
      retryable: false,
    });
  }

  try {
    return JSON.parse(rawText);
  } catch {
    throw new GeminiServiceError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Request body must be valid JSON.",
      retryable: false,
    });
  }
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return errorResponse(
      new GeminiServiceError({
        code: "INVALID_INPUT",
        status: 415,
        message: "Content-Type must be application/json.",
        retryable: false,
      })
    );
  }

  // Basic request protection (single-instance sliding window)
  const clientId = getClientIdentifier(request);
  const rateLimit = generateApiRateLimiter.check(clientId);
  if (!rateLimit.allowed) {
    return errorResponse(
      new GeminiServiceError({
        code: "RATE_LIMITED",
        status: 429,
        message: "Too many generation requests. Please wait before trying again.",
        retryable: true,
      }),
      {
        "Retry-After": String(rateLimit.retryAfterSeconds),
        "X-RateLimit-Remaining": "0",
      }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await readJsonBodyWithLimit(request);
  } catch (error) {
    return errorResponse(classifyGeminiError(error));
  }

  const parsed = transcriptGenerationRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "request"}: ${issue.message}`
    );
    return errorResponse(
      new GeminiServiceError({
        code: "INVALID_INPUT",
        status: 400,
        message: "Please fix the highlighted input errors and try again.",
        retryable: false,
        issues,
      })
    );
  }

  try {
    await requireSession(request);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return errorResponse(classifyGeminiError(error));
  }

  if (!isGeminiConfigured()) {
    return errorResponse(createNotConfiguredError());
  }

  // Streaming NDJSON response: streams raw JSON deltas and emits a final
  // Zod-validated `result` event (or structured `error` event).
  if (parsed.data.stream) {
    const encoder = new TextEncoder();
    const input = parsed.data;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const sendEvent = (event: GenerationStreamEvent) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };

        try {
          for await (const event of streamStructuredContent(input, {
            signal: request.signal,
          })) {
            if (event.type === "result") {
              recordAiEvent({
                operation: "generate",
                status: "ok",
                latencyMs: Date.now() - startedAt,
                model: event.model,
                promptTokens: event.usage?.promptTokens,
                candidatesTokens: event.usage?.candidatesTokens,
                totalTokens: event.usage?.totalTokens,
              });
            } else if (event.type === "error") {
              recordAiEvent({
                operation: "generate",
                status: "error",
                latencyMs: Date.now() - startedAt,
                errorCode: event.code,
                errorCategory: "generation",
              });
            }
            sendEvent(event);
          }
        } catch (error) {
          const classified = classifyGeminiError(error, {
            externalAborted: request.signal.aborted,
          });
          recordAiEvent({
            operation: "generate",
            status: "error",
            latencyMs: Date.now() - startedAt,
            errorCode: classified.code,
            errorCategory: "generation",
          });
          sendEvent({
            type: "error",
            code: classified.code,
            message: classified.message,
            retryable: classified.retryable,
            ...(classified.setupGuide
              ? { setupGuide: classified.setupGuide }
              : {}),
          });
        } finally {
          try {
            controller.close();
          } catch {
            // Stream already closed or canceled by client.
          }
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        "X-RateLimit-Remaining": String(rateLimit.remaining),
      },
    });
  }

  // Non-streaming JSON response
  try {
    const result = await generateStructuredContent(parsed.data, {
      signal: request.signal,
    });
    recordAiEvent({
      operation: "generate",
      status: "ok",
      latencyMs: Date.now() - startedAt,
      model: result.model,
      promptTokens: result.usage?.promptTokens,
      candidatesTokens: result.usage?.candidatesTokens,
      totalTokens: result.usage?.totalTokens,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-RateLimit-Remaining": String(rateLimit.remaining),
      },
    });
  } catch (error) {
    const classified = classifyGeminiError(error, {
      externalAborted: request.signal.aborted,
    });
    recordAiEvent({
      operation: "generate",
      status: "error",
      latencyMs: Date.now() - startedAt,
      errorCode: classified.code,
      errorCategory: "generation",
    });
    return errorResponse(classified);
  }
}

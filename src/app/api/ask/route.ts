import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import {
  classifyGeminiError,
  createNotConfiguredError,
  generateApiRateLimiter,
  GeminiServiceError,
  isGeminiConfigured,
} from "@/lib/ai";
import { createDatabaseNotConfiguredError, isMongoConfigured } from "@/lib/db";
import { databaseErrorResponse, readBoundedJson, validateWithZod } from "@/lib/http/api-helpers";
import { runRagQuery, runRagQueryStream } from "@/lib/rag/service";
import { ragQueryRequestSchema, type RagStreamEvent } from "@/lib/validation";
import { recordAiEvent } from "@/lib/observability/metrics";

function getClientIdentifier(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "local-client";
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const rateLimit = generateApiRateLimiter.check(
    `ask:${getClientIdentifier(request)}`
  );
  if (!rateLimit.allowed) {
    return Response.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Too many questions sent in a short time. Please wait briefly.",
          retryable: true,
        },
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await readBoundedJson(request, 64 * 1024);
  } catch (error) {
    return databaseErrorResponse(error);
  }

  let input;
  try {
    input = validateWithZod(ragQueryRequestSchema, rawBody);
  } catch (error) {
    return databaseErrorResponse(error);
  }

  let session;
  try {
    session = await requireSession(request);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }

  if (!isMongoConfigured()) {
    return databaseErrorResponse(createDatabaseNotConfiguredError());
  }

  if (!isGeminiConfigured()) {
    const err = createNotConfiguredError();
    return Response.json(
      { error: err.toPublicPayload() },
      { status: err.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (input.stream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: RagStreamEvent) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };

        try {
          for await (const event of runRagQueryStream(input, {
            ownerId: session.id,
            signal: request.signal,
          })) {
            if (event.type === "done") {
              recordAiEvent({
                operation: "rag",
                status: "ok",
                latencyMs: Date.now() - startedAt,
                model: event.model,
                promptTokens: event.usage?.promptTokens,
                candidatesTokens: event.usage?.candidatesTokens,
                totalTokens: event.usage?.totalTokens,
              });
            } else if (event.type === "error") {
              recordAiEvent({
                operation: "rag",
                status: "error",
                latencyMs: Date.now() - startedAt,
                errorCode: event.code,
                errorCategory: "retrieval",
              });
            }
            send(event);
          }
        } catch (error) {
          const classified = classifyGeminiError(error, {
            externalAborted: request.signal.aborted,
          });
          send({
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
            // Stream already closed.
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
      },
    });
  }

  try {
    const answer = await runRagQuery(input, {
      ownerId: session.id,
      signal: request.signal,
    });
    return Response.json(
      { data: answer },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof GeminiServiceError) {
      return Response.json(
        { error: error.toPublicPayload() },
        { status: error.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return databaseErrorResponse(error);
  }
}

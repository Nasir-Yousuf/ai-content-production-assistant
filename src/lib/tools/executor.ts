import "server-only";

import type { FunctionCall } from "@google/genai";

import { scrubSecrets } from "@/lib/ai/errors";
import { scrubMongoSecrets } from "@/lib/db/errors";
import {
  assertToolAllowed,
  ToolSecurityError,
  type ToolExecutionContext,
} from "@/lib/tools/auth";
import { APPROVED_TOOL_REGISTRY } from "@/lib/tools/definitions";
import type {
  AssistantSourceExcerpt,
  ToolTraceEntry,
} from "@/lib/validation/tools";

export interface ExecutedToolOutcome {
  callId: string;
  toolName: string;
  /** Safe JSON payload passed back to Gemini inside `functionResponse.response`. */
  modelResponse: Record<string, unknown>;
  trace: ToolTraceEntry;
  sources: AssistantSourceExcerpt[];
}

function scrubAnySecret(text: string): string {
  return scrubMongoSecrets(scrubSecrets(text)).slice(0, 260);
}

/**
 * Safely executes one model-requested tool call through the full security pipeline:
 * 1. Explicit tool allowlist verification.
 * 2. Strict Zod argument validation.
 * 3. Server-side ownership & scope authorization inside tool handler.
 * 4. Isolated execution with scrubbed errors and timing trace.
 */
export async function executeApprovedToolCall(
  call: FunctionCall,
  context: ToolExecutionContext,
  fallbackId: string
): Promise<ExecutedToolOutcome> {
  const callId = call.id?.trim() || fallbackId;
  const toolName = call.name?.trim() || "unknown";
  const startedAt = Date.now();

  // 1. Allowlist check
  try {
    assertToolAllowed(toolName, context);
  } catch (err) {
    const code =
      err instanceof ToolSecurityError ? err.code : "TOOL_NOT_ALLOWED";
    const message =
      err instanceof Error ? err.message : "Tool execution denied.";
    return {
      callId,
      toolName,
      modelResponse: { error: { code, message } },
      trace: {
        callId,
        toolName,
        status: "denied",
        durationMs: Date.now() - startedAt,
        summary: message,
        errorCode: code,
      },
      sources: [],
    };
  }

  const tool = APPROVED_TOOL_REGISTRY.get(toolName);
  if (!tool) {
    return {
      callId,
      toolName,
      modelResponse: {
        error: {
          code: "TOOL_NOT_ALLOWED",
          message: `Tool "${toolName}" is not registered.`,
        },
      },
      trace: {
        callId,
        toolName,
        status: "denied",
        durationMs: Date.now() - startedAt,
        summary: "Tool not registered",
        errorCode: "TOOL_NOT_ALLOWED",
      },
      sources: [],
    };
  }

  // 2. Strict Zod argument validation
  const parsedArgs = tool.argsSchema.safeParse(call.args ?? {});
  if (!parsedArgs.success) {
    const issues = parsedArgs.error.issues
      .slice(0, 6)
      .map((issue) => `${issue.path.join(".") || "args"}: ${issue.message}`);
    return {
      callId,
      toolName,
      modelResponse: {
        error: {
          code: "INVALID_ARGUMENTS",
          message: "Invalid tool arguments.",
          issues,
        },
      },
      trace: {
        callId,
        toolName,
        status: "invalid_args",
        durationMs: Date.now() - startedAt,
        summary: `Invalid arguments: ${issues[0] ?? "validation failed"}`,
        errorCode: "INVALID_ARGUMENTS",
      },
      sources: [],
    };
  }

  // 3–4. Execute approved handler (authorization + scope enforced inside)
  try {
    const result = await tool.execute(parsedArgs.data, context);
    return {
      callId,
      toolName,
      modelResponse: { output: result.output },
      trace: {
        callId,
        toolName,
        status: "ok",
        durationMs: Date.now() - startedAt,
        summary: result.summary,
      },
      sources: result.sources ?? [],
    };
  } catch (error) {
    if (error instanceof ToolSecurityError) {
      return {
        callId,
        toolName,
        modelResponse: {
          error: { code: error.code, message: error.message },
        },
        trace: {
          callId,
          toolName,
          status: "denied",
          durationMs: Date.now() - startedAt,
          summary: error.message,
          errorCode: error.code,
        },
        sources: [],
      };
    }

    const safeMessage =
      error instanceof Error
        ? scrubAnySecret(error.message)
        : "Tool execution failed.";

    return {
      callId,
      toolName,
      modelResponse: {
        error: {
          code: "TOOL_EXECUTION_ERROR",
          message: "The requested backend tool failed to execute.",
        },
      },
      trace: {
        callId,
        toolName,
        status: "error",
        durationMs: Date.now() - startedAt,
        summary: safeMessage,
        errorCode: "TOOL_EXECUTION_ERROR",
      },
      sources: [],
    };
  }
}

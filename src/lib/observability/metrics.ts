export type AiOperation =
  | "generate"
  | "embed"
  | "search"
  | "rag"
  | "assistant"
  | "tool";

export type AiErrorCategory =
  | "provider"
  | "generation"
  | "embedding"
  | "retrieval"
  | "tool"
  | "validation"
  | "rate_limit"
  | "timeout";

export interface AiMetricEvent {
  id: string;
  timestamp: string;
  operation: AiOperation;
  status: "ok" | "error";
  latencyMs: number;
  model?: string;
  promptTokens?: number;
  candidatesTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  errorCode?: string;
  errorCategory?: AiErrorCategory;
  toolName?: string;
}

/**
 * Estimated list pricing in USD per 1,000,000 tokens.
 * Values are approximations for local observability — always verify against current
 * Google AI pricing before budgeting production workloads.
 */
export const ESTIMATED_PRICING_PER_1M: Record<
  string,
  { inputUsd: number; outputUsd: number }
> = {
  "gemini-3.5-flash-lite": { inputUsd: 0.1, outputUsd: 0.4 },
  "gemini-2.5-flash": { inputUsd: 0.3, outputUsd: 2.5 },
  "gemini-embedding-001": { inputUsd: 0.15, outputUsd: 0 },
};

export function estimateAiCostUsd(
  model: string | undefined,
  promptTokens = 0,
  candidatesTokens = 0
): number | undefined {
  if (!model) return undefined;
  const pricing = ESTIMATED_PRICING_PER_1M[model];
  if (!pricing) return undefined;
  const cost =
    (Math.max(0, promptTokens) / 1_000_000) * pricing.inputUsd +
    (Math.max(0, candidatesTokens) / 1_000_000) * pricing.outputUsd;
  return Number(cost.toFixed(6));
}

export function categorizeErrorCode(
  code: string | undefined,
  fallback: AiErrorCategory = "provider"
): AiErrorCategory {
  if (!code) return fallback;
  const upper = code.toUpperCase();
  if (upper.includes("RATE_LIMIT")) return "rate_limit";
  if (upper.includes("TIMEOUT")) return "timeout";
  if (upper.includes("INVALID_INPUT") || upper.includes("INVALID_ARG")) {
    return "validation";
  }
  if (upper.includes("TOOL") || upper.includes("UNAUTHORIZED") || upper.includes("SCOPE")) {
    return "tool";
  }
  if (upper.includes("DATABASE") || upper.includes("CONNECTION")) {
    return "retrieval";
  }
  if (upper.includes("INVALID_RESPONSE") || upper.includes("BLOCKED")) {
    return "generation";
  }
  return fallback;
}

const MAX_EVENTS = 500;

interface MetricsStore {
  startedAt: string;
  events: AiMetricEvent[];
  seq: number;
}

declare global {
  var __castcraftMetricsStore: MetricsStore | undefined;
}

function getStore(): MetricsStore {
  if (!globalThis.__castcraftMetricsStore) {
    globalThis.__castcraftMetricsStore = {
      startedAt: new Date().toISOString(),
      events: [],
      seq: 0,
    };
  }
  return globalThis.__castcraftMetricsStore;
}

export interface RecordAiEventInput {
  operation: AiOperation;
  status: "ok" | "error";
  latencyMs: number;
  model?: string;
  promptTokens?: number;
  candidatesTokens?: number;
  totalTokens?: number;
  errorCode?: string;
  errorCategory?: AiErrorCategory;
  toolName?: string;
}

/**
 * Records a privacy-safe observability event (never accepts prompts, transcripts,
 * API keys, URIs, or user secrets).
 */
export function recordAiEvent(input: RecordAiEventInput): AiMetricEvent {
  const store = getStore();
  store.seq += 1;

  const promptTokens = input.promptTokens ?? 0;
  const candidatesTokens = input.candidatesTokens ?? 0;
  const totalTokens = input.totalTokens ?? promptTokens + candidatesTokens;
  const estimatedCostUsd =
    totalTokens > 0
      ? estimateAiCostUsd(input.model, promptTokens, candidatesTokens)
      : undefined;

  const event: AiMetricEvent = {
    id: `evt-${store.seq}`,
    timestamp: new Date().toISOString(),
    operation: input.operation,
    status: input.status,
    latencyMs: Math.max(0, Math.round(input.latencyMs)),
    ...(input.model ? { model: input.model } : {}),
    ...(promptTokens > 0 ? { promptTokens } : {}),
    ...(candidatesTokens > 0 ? { candidatesTokens } : {}),
    ...(totalTokens > 0 ? { totalTokens } : {}),
    ...(estimatedCostUsd !== undefined ? { estimatedCostUsd } : {}),
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    ...(input.status === "error"
      ? {
          errorCategory:
            input.errorCategory ?? categorizeErrorCode(input.errorCode),
        }
      : {}),
    ...(input.toolName ? { toolName: input.toolName } : {}),
  };

  store.events.push(event);
  if (store.events.length > MAX_EVENTS) {
    store.events.splice(0, store.events.length - MAX_EVENTS);
  }

  return event;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[idx];
}

export interface OperationSummary {
  operation: AiOperation;
  requests: number;
  errors: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface ObservabilitySnapshot {
  windowStartedAt: string;
  totalRequests: number;
  totalErrors: number;
  errorRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  tokens: {
    promptTokens: number;
    candidatesTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  failuresByCategory: Record<AiErrorCategory, number>;
  byOperation: OperationSummary[];
  recentEvents: AiMetricEvent[];
}

export function getObservabilitySnapshot(): ObservabilitySnapshot {
  const store = getStore();
  const events = store.events;

  const latencies = events.map((e) => e.latencyMs);
  const totalRequests = events.length;
  const totalErrors = events.filter((e) => e.status === "error").length;

  let promptTokens = 0;
  let candidatesTokens = 0;
  let totalTokens = 0;
  let estimatedCostUsd = 0;

  const failuresByCategory: Record<AiErrorCategory, number> = {
    provider: 0,
    generation: 0,
    embedding: 0,
    retrieval: 0,
    tool: 0,
    validation: 0,
    rate_limit: 0,
    timeout: 0,
  };

  const opMap = new Map<AiOperation, AiMetricEvent[]>();
  for (const evt of events) {
    promptTokens += evt.promptTokens ?? 0;
    candidatesTokens += evt.candidatesTokens ?? 0;
    totalTokens += evt.totalTokens ?? 0;
    estimatedCostUsd += evt.estimatedCostUsd ?? 0;

    if (evt.status === "error" && evt.errorCategory) {
      failuresByCategory[evt.errorCategory] += 1;
    }

    const list = opMap.get(evt.operation) ?? [];
    list.push(evt);
    opMap.set(evt.operation, list);
  }

  const byOperation: OperationSummary[] = [];
  for (const [operation, list] of opMap) {
    const opLatencies = list.map((e) => e.latencyMs);
    byOperation.push({
      operation,
      requests: list.length,
      errors: list.filter((e) => e.status === "error").length,
      avgLatencyMs:
        opLatencies.length > 0
          ? Math.round(
              opLatencies.reduce((s, n) => s + n, 0) / opLatencies.length
            )
          : 0,
      p95LatencyMs: percentile(opLatencies, 95),
      totalTokens: list.reduce((s, e) => s + (e.totalTokens ?? 0), 0),
      estimatedCostUsd: Number(
        list
          .reduce((s, e) => s + (e.estimatedCostUsd ?? 0), 0)
          .toFixed(6)
      ),
    });
  }

  return {
    windowStartedAt: store.startedAt,
    totalRequests,
    totalErrors,
    errorRate:
      totalRequests > 0 ? Number((totalErrors / totalRequests).toFixed(4)) : 0,
    avgLatencyMs:
      latencies.length > 0
        ? Math.round(latencies.reduce((s, n) => s + n, 0) / latencies.length)
        : 0,
    p95LatencyMs: percentile(latencies, 95),
    tokens: {
      promptTokens,
      candidatesTokens,
      totalTokens,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    },
    failuresByCategory,
    byOperation,
    recentEvents: [...events].slice(-25).reverse(),
  };
}

export function resetObservabilityMetrics(): void {
  globalThis.__castcraftMetricsStore = {
    startedAt: new Date().toISOString(),
    events: [],
    seq: 0,
  };
}

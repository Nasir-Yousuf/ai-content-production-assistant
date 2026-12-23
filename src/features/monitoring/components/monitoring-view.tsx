"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import type { ObservabilitySnapshot } from "@/lib/observability/metrics";

interface EvalReportShape {
  runAt: string;
  mode: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  passRate: number;
  criteriaAverages: Record<string, number>;
  llmJudgeLimitations: string[];
  cases: Array<{
    id: string;
    category: string;
    name: string;
    passed: boolean;
    notes: string;
  }>;
}

interface MonitoringPayload {
  observability: ObservabilitySnapshot;
  evaluation: EvalReportShape | null;
}

const CRITERION_LABELS: Record<string, string> = {
  factualAccuracy: "Factual Accuracy",
  relevance: "Relevance",
  groundedness: "Groundedness",
  completeness: "Completeness",
  formatCompliance: "Output Format Compliance",
  hallucinationResistance: "Hallucination Resistance",
  retrievalRelevance: "Retrieval Relevance (MRR)",
  toolCorrectness: "Tool Execution Correctness",
};

export function MonitoringView() {
  const [data, setData] = useState<MonitoringPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/monitoring", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError("Failed to load observability snapshot.");
        return;
      }
      setData(json.data as MonitoringPayload);
    } catch {
      setError("Network error while loading monitoring data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/monitoring", { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          setError("Failed to load observability snapshot.");
          return;
        }
        setData(json.data as MonitoringPayload);
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading monitoring data.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const obs = data?.observability;
  const evalReport = data?.evaluation;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Monitoring & Evals"
        badge={<Badge variant="accent">Developer View</Badge>}
        description="Privacy-safe AI telemetry (latency, errors, token usage, estimated cost) and repeatable evaluation results. No prompts, transcripts, or secrets are ever logged."
        actions={
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={loadSnapshot}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {error ? (
        <div className="rounded-lg border border-danger-border bg-danger-muted px-4 py-3 text-xs text-danger">
          {error}
        </div>
      ) : null}

      {loading && !data ? (
        <Card className="flex items-center justify-center gap-2 py-12 text-sm text-foreground-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading telemetry...
        </Card>
      ) : obs ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total AI Requests"
              value={String(obs.totalRequests)}
              meta={`Since ${new Date(obs.windowStartedAt).toLocaleTimeString()}`}
              icon={Activity}
            />
            <StatCard
              label="Error Rate"
              value={`${(obs.errorRate * 100).toFixed(1)}%`}
              meta={`${obs.totalErrors} total failures`}
              icon={AlertTriangle}
              tone={obs.totalErrors > 0 ? "warning" : "success"}
            />
            <StatCard
              label="Latency (Avg / p95)"
              value={`${obs.avgLatencyMs} / ${obs.p95LatencyMs} ms`}
              meta="Across active server process"
              icon={Clock}
              tone="accent"
            />
            <StatCard
              label="Est. Cost / Tokens"
              value={`$${obs.tokens.estimatedCostUsd.toFixed(4)}`}
              meta={`${obs.tokens.totalTokens.toLocaleString("en-US")} tokens`}
              icon={Coins}
            />
          </section>

          <div className="grid gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle>Metrics by Operation</CardTitle>
                <CardDescription>
                  Aggregated latency, failures, tokens, and estimated USD cost.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {obs.byOperation.length === 0 ? (
                  <p className="py-6 text-center text-xs text-foreground-subtle">
                    No AI requests recorded in this server session yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border text-foreground-subtle">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Operation</th>
                          <th className="py-2 pr-3 font-medium">Reqs</th>
                          <th className="py-2 pr-3 font-medium">Errors</th>
                          <th className="py-2 pr-3 font-medium">Avg / p95</th>
                          <th className="py-2 pr-3 font-medium">Tokens</th>
                          <th className="py-2 font-medium">Est. Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {obs.byOperation.map((row) => (
                          <tr key={row.operation}>
                            <td className="py-2 pr-3 font-mono font-medium text-foreground">
                              {row.operation}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {row.requests}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {row.errors}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {row.avgLatencyMs} / {row.p95LatencyMs} ms
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {row.totalTokens.toLocaleString("en-US")}
                            </td>
                            <td className="py-2 font-mono tabular-nums">
                              ${row.estimatedCostUsd.toFixed(5)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle>Failures by Category</CardTitle>
                <CardDescription>
                  Safe error classifications across AI and retrieval routes.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  {Object.entries(obs.failuresByCategory).map(
                    ([category, count]) => (
                      <div
                        key={category}
                        className="flex items-center justify-between rounded-lg border border-border bg-surface-muted/40 px-3 py-2"
                      >
                        <dt className="font-mono text-foreground-muted">
                          {category}
                        </dt>
                        <dd className="font-semibold tabular-nums text-foreground">
                          {count}
                        </dd>
                      </div>
                    )
                  )}
                </dl>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}

      {/* Latest Evaluation Suite Report */}
      <Card>
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className="h-4 w-4 text-accent"
                aria-hidden="true"
              />
              <CardTitle className="text-base">
                Latest Evaluation Suite Results
              </CardTitle>
            </div>
            {evalReport ? (
              <Badge
                variant={evalReport.failedCases === 0 ? "success" : "danger"}
              >
                {evalReport.passedCases}/{evalReport.totalCases} Passed (
                {Math.round(evalReport.passRate * 100)}%)
              </Badge>
            ) : (
              <Badge variant="outline">Run npm run eval</Badge>
            )}
          </div>
          {evalReport ? (
            <CardDescription>
              Mode: <code className="font-mono">{evalReport.mode}</code> • Run
              at {new Date(evalReport.runAt).toLocaleString()}
            </CardDescription>
          ) : (
            <CardDescription>
              No evaluation report found yet. Execute{" "}
              <code className="font-mono">npm run eval</code> to generate one.
            </CardDescription>
          )}
        </CardHeader>
        {evalReport ? (
          <CardContent className="space-y-6 pt-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(evalReport.criteriaAverages).map(
                ([key, score]) => (
                  <div
                    key={key}
                    className="rounded-lg border border-border bg-surface-muted/40 p-3"
                  >
                    <p className="text-[11px] font-medium text-foreground-muted">
                      {CRITERION_LABELS[key] ?? key}
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                      {Math.round(score * 100)}%
                    </p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${Math.round(score * 100)}%` }}
                      />
                    </div>
                  </div>
                )
              )}
            </div>

            <div className="space-y-2">
              {evalReport.cases.map((tc) => (
                <div
                  key={tc.id}
                  className="flex flex-col gap-1 rounded-lg border border-border px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2">
                    {tc.passed ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-success"
                        aria-hidden="true"
                      />
                    ) : (
                      <XCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <span className="font-semibold text-foreground">
                        {tc.name}
                      </span>
                      <p className="text-foreground-subtle">{tc.notes}</p>
                    </div>
                  </div>
                  <Badge variant="outline" className="w-fit shrink-0 font-mono">
                    {tc.category}
                  </Badge>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-dashed border-border-strong bg-surface-muted/30 p-4 text-xs text-foreground-muted">
              <p className="font-semibold text-foreground">
                Evaluation &amp; LLM-as-a-Judge Limitations
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {evalReport.llmJudgeLimitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </CardContent>
        ) : null}
      </Card>

      {/* Recent safe events */}
      {obs && obs.recentEvents.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Recent Safe Events</CardTitle>
            <CardDescription>
              Last {obs.recentEvents.length} metadata-only records (zero prompt
              or transcript content).
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-foreground-subtle">
                <tr>
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 pr-3 font-medium">Op</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Latency</th>
                  <th className="py-2 pr-3 font-medium">Model / Tool</th>
                  <th className="py-2 font-medium">Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {obs.recentEvents.map((evt) => (
                  <tr key={evt.id}>
                    <td className="py-2 pr-3 font-mono text-foreground-subtle">
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2 pr-3 font-mono">{evt.operation}</td>
                    <td className="py-2 pr-3">
                      <Badge
                        variant={evt.status === "ok" ? "success" : "danger"}
                      >
                        {evt.status}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
                      {evt.latencyMs} ms
                    </td>
                    <td className="py-2 pr-3 font-mono text-foreground-muted">
                      {evt.toolName ?? evt.model ?? "—"}
                    </td>
                    <td className="py-2 font-mono text-danger">
                      {evt.errorCode ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

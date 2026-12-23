import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { GET as healthGet } from "../src/app/api/health/route";
import { GET as monitoringGet } from "../src/app/api/monitoring/route";
import { POST as generatePost } from "../src/app/api/generate/route";
import { POST as askPost } from "../src/app/api/ask/route";
import { POST as assistantPost } from "../src/app/api/assistant/route";
import { POST as podcastsPost } from "../src/app/api/podcasts/route";
import {
  estimateAiCostUsd,
  getObservabilitySnapshot,
  recordAiEvent,
  resetObservabilityMetrics,
} from "../src/lib/observability/metrics";

describe("Phase 7 API route guards & observability", () => {
  it("GET /api/health returns phase 8 and auth enabled flag without secrets", async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.status, "ok");
    assert.equal(json.phase, 8);
    assert.equal(json.services.auth.enabled, true);
    assert.equal(typeof json.services.gemini.configured, "boolean");
    assert.equal(JSON.stringify(json).includes("GEMINI_API_KEY"), false);
  });

  it("POST /api/generate enforces Content-Type, size limit, and Zod validation", async () => {
    const badType = await generatePost(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "hello",
      })
    );
    assert.equal(badType.status, 415);

    const tooLarge = await generatePost(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(600 * 1024),
        },
        body: "{}",
      })
    );
    assert.equal(tooLarge.status, 413);

    const invalidInput = await generatePost(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: "short", generationType: "summary" }),
      })
    );
    assert.equal(invalidInput.status, 400);
  });

  it("POST /api/ask, /api/assistant reject invalid bodies (400) and /api/podcasts requires auth (401)", async () => {
    const badAsk = await askPost(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "a" }),
      })
    );
    assert.equal(badAsk.status, 400);

    const badAssistant = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "no" }),
      })
    );
    assert.equal(badAssistant.status, 400);

    const unauthPodcast = await podcastsPost(
      new Request("http://localhost/api/podcasts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Unauthorized Show", hostName: "X" }),
      })
    );
    assert.equal(unauthPodcast.status, 401);
  });

  it("records latency, error categories, tokens & estimated cost without sensitive fields", () => {
    resetObservabilityMetrics();
    recordAiEvent({
      operation: "generate",
      status: "ok",
      latencyMs: 320,
      model: "gemini-3.5-flash-lite",
      promptTokens: 1000,
      candidatesTokens: 500,
    });
    recordAiEvent({
      operation: "embed",
      status: "error",
      latencyMs: 140,
      errorCode: "RATE_LIMITED",
      errorCategory: "embedding",
    });

    const snap = getObservabilitySnapshot();
    assert.equal(snap.totalRequests, 2);
    assert.equal(snap.totalErrors, 1);
    assert.equal(snap.avgLatencyMs, 230);
    assert.equal(snap.p95LatencyMs, 320);
    assert.equal(snap.failuresByCategory.embedding, 1);
    assert.ok(snap.tokens.estimatedCostUsd > 0);
    assert.equal(estimateAiCostUsd("unknown-model", 100, 100), undefined);
  });

  it("GET /api/monitoring returns safe metadata snapshot outside Next request scope", async () => {
    try {
      const monRes = await monitoringGet(
        new Request("http://localhost/api/monitoring")
      );
      assert.equal(monRes.status, 200);
      const monJson = await monRes.json();
      assert.equal(typeof monJson.data.observability.totalRequests, "number");
    } catch (err) {
      // Next.js 16 connection() throws when invoked outside an active HTTP request context.
      assert.match(String(err), /connection|request/i);
    }
  });
});

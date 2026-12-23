import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ApiError,
  FunctionCallingConfigMode,
  type GenerateContentResponse,
} from "@google/genai";
import { ObjectId, type Db } from "mongodb";

import {
  DEFAULT_TOOL_ALLOWLIST,
  executeApprovedToolCall,
  getGeminiToolDeclarations,
  runAssistantQuery,
  runAssistantStream,
  type AgentModelsClient,
  type ToolExecutionContext,
} from "../src/lib/tools";
import { MONGODB_COLLECTIONS } from "../src/lib/db/collections";
import type { AssistantStreamEvent } from "../src/lib/validation/tools";

type DocRecord = Record<string, unknown> & { _id: ObjectId };

function matchesFilter(doc: DocRecord, filter: Record<string, unknown>): boolean {
  for (const [key, condition] of Object.entries(filter)) {
    const val = doc[key];
    if (condition instanceof ObjectId) {
      if (!(val instanceof ObjectId) || !val.equals(condition)) return false;
      continue;
    }
    if (
      typeof condition === "object" &&
      condition !== null &&
      "$in" in condition &&
      Array.isArray((condition as { $in: unknown[] }).$in)
    ) {
      const list = (condition as { $in: unknown[] }).$in;
      if (
        !list.some((item) =>
          item instanceof ObjectId && val instanceof ObjectId
            ? item.equals(val)
            : item === val
        )
      ) {
        return false;
      }
      continue;
    }
    if (val !== condition) return false;
  }
  return true;
}

function createMockDb(seed: Record<string, DocRecord[]>): Db {
  return {
    databaseName: "castcraft_tools_test",
    collection(name: string) {
      const rows = seed[name] ?? [];
      return {
        async findOne(filter: Record<string, unknown>) {
          const match = rows.find((r) => matchesFilter(r, filter));
          return match ? { ...match } : null;
        },
        find(filter: Record<string, unknown> = {}) {
          const filtered = rows.filter((r) => matchesFilter(r, filter));
          const cursor = {
            sort() {
              return cursor;
            },
            async toArray() {
              return filtered.map((r) => ({ ...r }));
            },
          };
          return cursor;
        },
      };
    },
  } as unknown as Db;
}

function makeModelResponse(options: {
  text?: string;
  functionCalls?: Array<{ id?: string; name: string; args?: Record<string, unknown> }>;
}): GenerateContentResponse {
  const parts = options.functionCalls
    ? options.functionCalls.map((fc) => ({ functionCall: fc }))
    : [{ text: options.text ?? "" }];

  return {
    text: options.text,
    functionCalls: options.functionCalls,
    candidates: [{ content: { role: "model", parts } }],
    usageMetadata: {
      promptTokenCount: 100,
      candidatesTokenCount: 40,
      totalTokens: 140,
    },
  } as unknown as GenerateContentResponse;
}

const podcastAId = new ObjectId();
const podcastBId = new ObjectId();
const epAId = new ObjectId();
const epBId = new ObjectId();
const trAId = new ObjectId();

function buildSeedDb(): Db {
  return createMockDb({
    [MONGODB_COLLECTIONS.podcasts]: [
      {
        _id: podcastAId,
        ownerId: "user-1",
        title: "Signal & Craft",
        hostName: "Maya",
      },
      {
        _id: podcastBId,
        ownerId: "user-2",
        title: "Private Show",
        hostName: "Other Host",
      },
    ],
    [MONGODB_COLLECTIONS.episodes]: [
      {
        _id: epAId,
        podcastId: podcastAId,
        ownerId: "user-1",
        title: "EP 01: Rough Cut Workflows",
        description: "How small teams streamline editing.",
        tags: ["editing"],
        status: "indexed",
        episodeNumber: 1,
        seasonNumber: 1,
        createdAt: new Date("2026-01-01"),
      },
      {
        _id: epBId,
        podcastId: podcastBId,
        ownerId: "user-2",
        title: "Secret Unreleased Episode",
        description: "Confidential roadmap.",
        tags: ["secret"],
        status: "indexed",
        createdAt: new Date("2026-01-02"),
      },
    ],
    [MONGODB_COLLECTIONS.transcripts]: [
      {
        _id: trAId,
        episodeId: epAId,
        podcastId: podcastAId,
        ownerId: "user-1",
        sourceFormat: "txt",
        wordCount: 420,
        hasTimestamps: true,
        speakerLabelsIncluded: true,
        indexingStatus: "indexed",
        chunkCount: 2,
      },
    ],
    [MONGODB_COLLECTIONS.transcriptChunks]: [
      {
        _id: new ObjectId(),
        chunkId: "chunk-abc-0",
        transcriptId: trAId,
        episodeId: epAId,
        podcastId: podcastAId,
        ownerId: "user-1",
        chunkIndex: 0,
        text: "Start with one structured transcript pass right after the rough cut.",
        embedding: [0.5, 0.5], // must NEVER be returned to Gemini!
        startTimestamp: "00:42",
        speaker: "Daniel",
      },
    ],
    [MONGODB_COLLECTIONS.generatedAssets]: [
      {
        _id: new ObjectId(),
        episodeId: epAId,
        podcastId: podcastAId,
        generationType: "summary",
        model: "gemini-3.5-flash-lite",
        createdAt: new Date("2026-01-03"),
      },
    ],
  });
}

describe("Phase 6 tool declarations & security enforcement", () => {
  it("declares exactly the 4 approved tools with Gemini-safe JSON schemas", () => {
    const declarations = getGeminiToolDeclarations();
    assert.deepEqual(
      declarations.map((d) => d.name).sort(),
      [
        "getEpisodeDetails",
        "getTranscriptExcerpt",
        "searchEpisodes",
        "searchTranscript",
      ]
    );
    for (const decl of declarations) {
      const json = JSON.stringify(decl.parametersJsonSchema);
      assert.equal(json.includes('"$schema"'), false);
      assert.equal(json.includes('"minLength"'), false);
      assert.equal(json.includes('"maxLength"'), false);
    }
  });

  it("blocks disallowed / unknown tools", async () => {
    const ctx: ToolExecutionContext = {
      ownerId: "user-1",
      allowedTools: DEFAULT_TOOL_ALLOWLIST,
      db: buildSeedDb(),
    };
    const outcome = await executeApprovedToolCall(
      { id: "c1", name: "dropDatabase", args: {} },
      ctx,
      "fallback"
    );
    assert.equal(outcome.trace.status, "denied");
    assert.equal(outcome.trace.errorCode, "TOOL_NOT_ALLOWED");
  });

  it("rejects invalid Zod arguments safely", async () => {
    const ctx: ToolExecutionContext = {
      ownerId: "user-1",
      allowedTools: DEFAULT_TOOL_ALLOWLIST,
      db: buildSeedDb(),
    };
    const badId = await executeApprovedToolCall(
      { id: "c1", name: "getEpisodeDetails", args: { episodeId: "not-hex" } },
      ctx,
      "fallback"
    );
    assert.equal(badId.trace.status, "invalid_args");
    assert.equal(badId.trace.errorCode, "INVALID_ARGUMENTS");

    const missingKey = await executeApprovedToolCall(
      {
        id: "c2",
        name: "getTranscriptExcerpt",
        args: { episodeId: epAId.toHexString() },
      },
      ctx,
      "fallback"
    );
    assert.equal(missingKey.trace.status, "invalid_args");
  });

  it("enforces user ownership and scope restrictions", async () => {
    const db = buildSeedDb();
    const ctxUser1: ToolExecutionContext = {
      ownerId: "user-1",
      allowedTools: DEFAULT_TOOL_ALLOWLIST,
      db,
    };

    // Accessing another user's episode must be denied
    const unauth = await executeApprovedToolCall(
      {
        id: "c1",
        name: "getEpisodeDetails",
        args: { episodeId: epBId.toHexString() },
      },
      ctxUser1,
      "fallback"
    );
    assert.equal(unauth.trace.status, "denied");
    assert.equal(unauth.trace.errorCode, "UNAUTHORIZED");

    // Scope violation trying to query a different podcast
    const scopedCtx: ToolExecutionContext = {
      ...ctxUser1,
      scope: { podcastId: podcastAId.toHexString() },
    };
    const escalation = await executeApprovedToolCall(
      {
        id: "c2",
        name: "searchEpisodes",
        args: { podcastId: podcastBId.toHexString() },
      },
      scopedCtx,
      "fallback"
    );
    assert.equal(escalation.trace.status, "denied");
    assert.equal(escalation.trace.errorCode, "SCOPE_VIOLATION");
  });

  it("executes all 4 approved tools accurately without leaking embeddings", async () => {
    const ctx: ToolExecutionContext = {
      ownerId: "user-1",
      allowedTools: DEFAULT_TOOL_ALLOWLIST,
      db: buildSeedDb(),
      embedFn: async () => ({ vector: [1, 0], model: "gemini-embedding-001" }),
      searchFn: async () => [
        {
          chunkId: "chunk-abc-0",
          transcriptId: trAId.toHexString(),
          episodeId: epAId.toHexString(),
          episodeTitle: "EP 01: Rough Cut Workflows",
          podcastId: podcastAId.toHexString(),
          podcastTitle: "Signal & Craft",
          chunkIndex: 0,
          text: "Start with one structured transcript pass right after the rough cut.",
          score: 0.91,
          startTimestamp: "00:42",
          speaker: "Daniel",
          embeddingModel: "gemini-embedding-001",
        },
      ],
    };

    const r1 = await executeApprovedToolCall(
      { id: "1", name: "searchEpisodes", args: { query: "rough cut" } },
      ctx,
      "1"
    );
    assert.equal(r1.trace.status, "ok");
    assert.equal((r1.modelResponse.output as { episodes: unknown[] }).episodes.length, 1);

    const r2 = await executeApprovedToolCall(
      { id: "2", name: "getEpisodeDetails", args: { episodeId: epAId.toHexString() } },
      ctx,
      "2"
    );
    assert.equal(r2.trace.status, "ok");
    assert.equal((r2.modelResponse.output as { found: boolean }).found, true);

    const r3 = await executeApprovedToolCall(
      { id: "3", name: "searchTranscript", args: { query: "transcript pass" } },
      ctx,
      "3"
    );
    assert.equal(r3.trace.status, "ok");
    assert.equal(r3.sources.length, 1);

    const r4 = await executeApprovedToolCall(
      {
        id: "4",
        name: "getTranscriptExcerpt",
        args: { episodeId: epAId.toHexString(), chunkIndex: 0 },
      },
      ctx,
      "4"
    );
    assert.equal(r4.trace.status, "ok");
    assert.equal(JSON.stringify(r4.modelResponse).includes("embedding"), false);
  });

  it("handles tool execution failures without leaking secrets", async () => {
    const failingDb = {
      collection() {
        return {
          find() {
            throw new Error(
              "Connection failed to mongodb+srv://admin:supersecret@cluster.mongodb.net/db"
            );
          },
        };
      },
    } as unknown as Db;

    const outcome = await executeApprovedToolCall(
      { id: "f1", name: "searchEpisodes", args: {} },
      { ownerId: "user-1", allowedTools: DEFAULT_TOOL_ALLOWLIST, db: failingDb },
      "f1"
    );
    assert.equal(outcome.trace.status, "error");
    assert.equal(outcome.trace.summary.includes("supersecret"), false);
    assert.match(outcome.trace.summary, /\[REDACTED_MONGODB_URI\]/);
  });
});

describe("Phase 6 multi-turn function-calling orchestrator", () => {
  it("supports direct answer with no tool call", async () => {
    const mock: AgentModelsClient = {
      async generateContent() {
        return makeModelResponse({ text: "You can ask about any indexed episode." });
      },
    };

    const result = await runAssistantQuery(
      { question: "What can you help me with?", stream: false },
      { model: "gemini-3.5-flash-lite", modelsClient: mock, toolContext: { db: buildSeedDb() } }
    );
    assert.equal(result.toolTrace.length, 0);
    assert.equal(result.iterations, 1);
    assert.match(result.answer, /indexed episode/i);
  });

  it("completes a multi-tool conversation across multiple turns", async () => {
    let step = 0;
    const mock: AgentModelsClient = {
      async generateContent() {
        step += 1;
        if (step === 1) {
          return makeModelResponse({
            functionCalls: [
              { id: "call-1", name: "searchEpisodes", args: { query: "Rough Cut" } },
            ],
          });
        }
        if (step === 2) {
          return makeModelResponse({
            functionCalls: [
              {
                id: "call-2",
                name: "getEpisodeDetails",
                args: { episodeId: epAId.toHexString() },
              },
              {
                id: "call-3",
                name: "getTranscriptExcerpt",
                args: { episodeId: epAId.toHexString(), chunkIndex: 0 },
              },
            ],
          });
        }
        return makeModelResponse({
          text: 'In "EP 01: Rough Cut Workflows", Daniel says to start with one transcript pass (00:42).',
        });
      },
    };

    const result = await runAssistantQuery(
      { question: "Find the rough cut episode and quote Daniel's tip.", stream: false },
      {
        model: "gemini-3.5-flash-lite",
        modelsClient: mock,
        toolContext: { ownerId: "user-1", db: buildSeedDb() },
      }
    );

    assert.equal(result.iterations, 3);
    assert.equal(result.toolTrace.length, 3);
    assert.equal(result.sources.length, 1);
    assert.match(result.answer, /00:42/);
  });

  it("enforces max tool-call iterations cleanly using FunctionCallingConfigMode.NONE", async () => {
    const seenModes: (string | undefined)[] = [];
    const mock: AgentModelsClient = {
      async generateContent(params) {
        seenModes.push(params.config?.toolConfig?.functionCallingConfig?.mode);
        if (seenModes.length === 2) {
          return makeModelResponse({ text: "Final forced answer." });
        }
        return makeModelResponse({
          functionCalls: [{ id: "loop", name: "searchEpisodes", args: {} }],
        });
      },
    };

    const result = await runAssistantQuery(
      { question: "Keep searching forever.", stream: false },
      {
        model: "gemini-3.5-flash-lite",
        maxIterations: 2,
        modelsClient: mock,
        toolContext: { ownerId: "user-1", db: buildSeedDb() },
      }
    );

    assert.equal(seenModes[0], FunctionCallingConfigMode.AUTO);
    assert.equal(seenModes[1], FunctionCallingConfigMode.NONE);
    assert.equal(result.answer, "Final forced answer.");
  });

  it("emits safe error event on Gemini provider failure", async () => {
    const mock: AgentModelsClient = {
      async generateContent() {
        throw new ApiError({ message: "Service unavailable", status: 503 });
      },
    };

    const events: AssistantStreamEvent[] = [];
    for await (const event of runAssistantStream(
      { question: "Find episodes.", stream: true },
      { model: "gemini-3.5-flash-lite", modelsClient: mock, toolContext: { db: buildSeedDb() } }
    )) {
      events.push(event);
    }

    const last = events[events.length - 1];
    assert.equal(last?.type, "error");
    if (last?.type === "error") {
      assert.equal(last.code, "PROVIDER_ERROR");
      assert.equal(last.retryable, true);
    }
  });
});

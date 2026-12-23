import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiError } from "@google/genai";
import { ObjectId, type Db } from "mongodb";

import {
  cosineSimilarity,
  embedDocumentTexts,
  embedSearchQuery,
  GeminiServiceError,
  l2Normalize,
  type GeminiEmbedModelsClient,
} from "../src/lib/ai";
import {
  buildVectorSearchIndexDefinition,
  createEpisode,
  createPodcast,
  deleteEpisode,
  deleteTranscript,
  getEpisodeById,
  listChunksByTranscriptId,
  MONGODB_COLLECTIONS,
  searchTranscriptChunksByVector,
  updateTranscript,
  upsertTranscript,
} from "../src/lib/db";
import {
  chunkTranscript,
  normalizeTranscriptText,
  parseTranscriptSegments,
} from "../src/lib/embeddings/chunking";
import {
  indexTranscript,
  semanticSearchTranscripts,
} from "../src/lib/embeddings/pipeline";
import { indexTranscriptOptionsSchema } from "../src/lib/validation";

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
      const found = list.some((item) =>
        item instanceof ObjectId && val instanceof ObjectId
          ? item.equals(val)
          : item === val
      );
      if (!found) return false;
      continue;
    }
    if (val !== condition) return false;
  }
  return true;
}

function applyUpdate(doc: DocRecord, update: Record<string, unknown>): DocRecord {
  const next: DocRecord = { ...doc };
  const $set = update.$set as Record<string, unknown> | undefined;
  const $unset = update.$unset as Record<string, unknown> | undefined;
  if ($set) Object.assign(next, $set);
  if ($unset) {
    for (const key of Object.keys($unset)) delete next[key];
  }
  return next;
}

function createInMemoryVectorDb(onAggregate?: (pipeline: unknown[]) => void): Db {
  const store = new Map<string, DocRecord[]>();

  function getRows(name: string): DocRecord[] {
    let rows = store.get(name);
    if (!rows) {
      rows = [];
      store.set(name, rows);
    }
    return rows;
  }

  return {
    databaseName: "castcraft_vector_test",
    collection(name: string) {
      const rows = getRows(name);
      return {
        async insertOne(doc: Record<string, unknown>) {
          const _id = doc._id instanceof ObjectId ? doc._id : new ObjectId();
          rows.push({ ...doc, _id } as DocRecord);
          return { insertedId: _id, acknowledged: true };
        },
        async insertMany(docs: Record<string, unknown>[]) {
          const insertedIds: Record<number, ObjectId> = {};
          docs.forEach((doc, i) => {
            const _id = doc._id instanceof ObjectId ? doc._id : new ObjectId();
            rows.push({ ...doc, _id } as DocRecord);
            insertedIds[i] = _id;
          });
          return { insertedCount: docs.length, insertedIds };
        },
        async findOne(filter: Record<string, unknown>) {
          const match = rows.find((r) => matchesFilter(r, filter));
          return match ? { ...match } : null;
        },
        find(filter: Record<string, unknown> = {}) {
          let results = rows.filter((r) => matchesFilter(r, filter));
          const cursor = {
            sort(spec: Record<string, number>) {
              const [[field, dir]] = Object.entries(spec);
              results = [...results].sort((a, b) => {
                const av = a[field];
                const bv = b[field];
                if (typeof av === "number" && typeof bv === "number") {
                  return dir >= 0 ? av - bv : bv - av;
                }
                const at = av instanceof Date ? av.getTime() : String(av ?? "");
                const bt = bv instanceof Date ? bv.getTime() : String(bv ?? "");
                if (at < bt) return dir >= 0 ? -1 : 1;
                if (at > bt) return dir >= 0 ? 1 : -1;
                return 0;
              });
              return cursor;
            },
            async toArray() {
              return results.map((r) => ({ ...r }));
            },
          };
          return cursor;
        },
        async countDocuments(filter: Record<string, unknown> = {}) {
          return rows.filter((r) => matchesFilter(r, filter)).length;
        },
        async findOneAndUpdate(
          filter: Record<string, unknown>,
          update: Record<string, unknown>
        ) {
          const idx = rows.findIndex((r) => matchesFilter(r, filter));
          if (idx === -1) return null;
          rows[idx] = applyUpdate(rows[idx], update);
          return { ...rows[idx] };
        },
        async updateOne(
          filter: Record<string, unknown>,
          update: Record<string, unknown>
        ) {
          const idx = rows.findIndex((r) => matchesFilter(r, filter));
          if (idx === -1) return { modifiedCount: 0, matchedCount: 0 };
          rows[idx] = applyUpdate(rows[idx], update);
          return { modifiedCount: 1, matchedCount: 1 };
        },
        async updateMany(
          filter: Record<string, unknown>,
          update: Record<string, unknown>
        ) {
          let modifiedCount = 0;
          for (let i = 0; i < rows.length; i += 1) {
            if (matchesFilter(rows[i], filter)) {
              rows[i] = applyUpdate(rows[i], update);
              modifiedCount += 1;
            }
          }
          return { modifiedCount, matchedCount: modifiedCount };
        },
        async deleteOne(filter: Record<string, unknown>) {
          const idx = rows.findIndex((r) => matchesFilter(r, filter));
          if (idx === -1) return { deletedCount: 0 };
          rows.splice(idx, 1);
          return { deletedCount: 1 };
        },
        async deleteMany(filter: Record<string, unknown>) {
          const before = rows.length;
          const remaining = rows.filter((r) => !matchesFilter(r, filter));
          rows.length = 0;
          rows.push(...remaining);
          return { deletedCount: before - remaining.length };
        },
        aggregate(pipeline: unknown[]) {
          onAggregate?.(pipeline);
          const vsStage = (
            pipeline[0] as {
              $vectorSearch?: {
                queryVector: number[];
                filter?: Record<string, unknown>;
                limit: number;
              };
            }
          ).$vectorSearch;

          const minScoreMatch = pipeline.find(
            (s) => typeof s === "object" && s !== null && "$match" in s
          ) as { $match: { score?: { $gte?: number } } } | undefined;
          const minScore = minScoreMatch?.$match.score?.$gte ?? 0;

          const scored = rows
            .filter((row) =>
              vsStage?.filter ? matchesFilter(row, vsStage.filter) : true
            )
            .map((row) => ({
              ...row,
              score: cosineSimilarity(
                vsStage?.queryVector ?? [],
                row.embedding as number[]
              ),
            }))
            .filter((row) => row.score >= minScore)
            .sort((a, b) => b.score - a.score)
            .slice(0, vsStage?.limit ?? 8);

          return {
            async toArray() {
              return scored;
            },
          };
        },
      };
    },
  } as unknown as Db;
}

/** Deterministic 4-dim semantic mock embedding based on topic keywords. */
function topicVector(text: string): number[] {
  const lower = text.toLowerCase();
  const v = [
    lower.includes("edit") || lower.includes("rough cut") || lower.includes("clip") ? 0.9 : 0.1,
    lower.includes("quote") || lower.includes("verbatim") || lower.includes("audio") ? 0.9 : 0.1,
    lower.includes("seo") || lower.includes("youtube") || lower.includes("title") ? 0.9 : 0.1,
    lower.includes("sponsor") || lower.includes("monetiz") ? 0.9 : 0.1,
  ];
  // Intentionally return non-unit magnitude (like live gemini-embedding-001 truncated vectors)
  return v.map((n) => n * 0.58);
}

function makeMockEmbedClient(
  opts?: {
    onCall?: (texts: string[], taskType?: string) => void;
    failNext?: Error;
    wrongDims?: boolean;
  }
): GeminiEmbedModelsClient {
  let shouldFail = opts?.failNext;
  return {
    async embedContent(params) {
      const contents = Array.isArray(params.contents)
        ? params.contents.map(String)
        : [String(params.contents)];
      opts?.onCall?.(contents, params.config?.taskType);

      if (shouldFail) {
        const err = shouldFail;
        shouldFail = undefined;
        throw err;
      }

      return {
        embeddings: contents.map((text) => ({
          values: opts?.wrongDims ? [0.1, 0.2] : topicVector(text),
        })),
      };
    },
  };
}

const TIMESTAMPED_TRANSCRIPT = `[00:00] Maya: Welcome back to Signal & Craft. Today we discuss podcast editing workflows and rough cut habits for small production teams.
[00:45] Daniel: Start with a single transcript pass right after the rough cut finishes. That keeps every downstream clip and summary grounded in real statements.
[01:30] Daniel: Second rule is strict quote discipline. Never rewrite a verbatim quote until it sounds synthetic; keep exact speaker wording and double-check against the original audio.
[02:15] Maya: Let's talk about YouTube titles and SEO packaging. Honest titles outperform exaggerated clickbait because viewers stay longer when the video delivers what the title promises.`;

const PLAIN_TRANSCRIPT =
  "This plain transcript has no timestamps at all. It talks about podcast monetization and sponsor integrations for niche B2B shows. Teams should align sponsors carefully with audience trust.";

describe("Phase 4 normalization & configurable chunking", () => {
  it("validates chunk size and overlap bounds", () => {
    assert.equal(
      indexTranscriptOptionsSchema.safeParse({
        chunkSizeChars: 300,
        chunkOverlapChars: 300,
      }).success,
      false
    );
    assert.equal(
      indexTranscriptOptionsSchema.safeParse({
        chunkSizeChars: 600,
        chunkOverlapChars: 120,
      }).success,
      true
    );
  });

  it("normalizes whitespace while preserving timestamps & speakers", () => {
    const messy = "\uFEFF[00:00]   Maya:   Hello\r\n\r\n\r\n[00:10] Daniel: World!  ";
    const normalized = normalizeTranscriptText(messy);
    assert.equal(normalized.includes("\r"), false);
    assert.equal(normalized.startsWith("[00:00] Maya: Hello"), true);
    assert.ok(normalized.includes("[00:10] Daniel: World!"));
  });

  it("chunks along sentence boundaries with overlap, timestamps & stable chunk IDs", () => {
    const first = chunkTranscript(TIMESTAMPED_TRANSCRIPT, "txt", {
      episodeId: "ep123",
      chunkSizeChars: 260,
      chunkOverlapChars: 80,
    });
    const second = chunkTranscript(TIMESTAMPED_TRANSCRIPT, "txt", {
      episodeId: "ep123",
      chunkSizeChars: 260,
      chunkOverlapChars: 80,
    });

    assert.ok(first.chunks.length >= 2);
    assert.equal(first.transcriptHash, second.transcriptHash);
    assert.equal(first.chunks[0].chunkId, second.chunks[0].chunkId);
    assert.equal(first.chunks[0].startTimestamp, "00:00");
    assert.equal(first.chunks[0].startSeconds, 0);
    assert.ok(first.chunks[0].speaker?.includes("Maya"));

    // Plain transcript must never fabricate timestamps
    const plain = chunkTranscript(PLAIN_TRANSCRIPT, "txt", {
      episodeId: "ep456",
      chunkSizeChars: 300,
      chunkOverlapChars: 50,
    });
    assert.equal(plain.chunks[0].startTimestamp, undefined);
    assert.equal(plain.chunks[0].startSeconds, undefined);
  });

  it("parses SRT and JSON transcript segments with timestamps", () => {
    const srt = `1\n00:00:05,000 --> 00:00:09,500\nMaya: First cue.\n\n2\n00:00:10,000 --> 00:00:14,000\nDaniel: Second cue.`;
    const srtSegs = parseTranscriptSegments(srt, "srt");
    assert.equal(srtSegs.length, 2);
    assert.equal(srtSegs[0].startSeconds, 5);
    assert.equal(srtSegs[1].endSeconds, 14);
    assert.equal(srtSegs[0].speaker, "Maya");

    const json = JSON.stringify([
      { start: 12, end: 18, speaker: "Host", text: "Intro segment here." },
    ]);
    const jsonSegs = parseTranscriptSegments(json, "json");
    assert.equal(jsonSegs[0].startSeconds, 12);
    assert.equal(jsonSegs[0].speaker, "Host");
  });
});

describe("Embedding generation & L2 normalization", () => {
  it("L2-normalizes truncated Matryoshka vectors and sets proper taskType", async () => {
    const seenTasks: (string | undefined)[] = [];
    const client = makeMockEmbedClient({
      onCall: (_texts, taskType) => seenTasks.push(taskType),
    });

    const docRes = await embedDocumentTexts(["podcast editing workflow"], {
      modelsClient: client,
      dimensions: 4,
      batchSize: 2,
    });
    const queryRes = await embedSearchQuery("editing clips", {
      modelsClient: client,
      dimensions: 4,
    });

    const docNorm = Math.sqrt(
      docRes.vectors[0].reduce((sum, v) => sum + v * v, 0)
    );
    const queryNorm = Math.sqrt(
      queryRes.vector.reduce((sum, v) => sum + v * v, 0)
    );

    assert.ok(Math.abs(docNorm - 1) < 1e-6);
    assert.ok(Math.abs(queryNorm - 1) < 1e-6);
    assert.deepEqual(seenTasks, ["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY"]);
    assert.ok(cosineSimilarity(docRes.vectors[0], queryRes.vector) > 0.9);
    assert.ok(Math.abs(l2Normalize([3, 4])[0] - 0.6) < 1e-6);
  });

  it("rejects dimension mismatches and retries transient 503 errors", async () => {
    await assert.rejects(
      () =>
        embedDocumentTexts(["hello"], {
          modelsClient: makeMockEmbedClient({ wrongDims: true }),
          dimensions: 4,
        }),
      (err: unknown) =>
        err instanceof GeminiServiceError && err.code === "INVALID_RESPONSE"
    );

    let calls = 0;
    const flakyClient: GeminiEmbedModelsClient = {
      async embedContent(params) {
        calls += 1;
        if (calls === 1) {
          throw new ApiError({ message: "Temporary", status: 503 });
        }
        const texts = Array.isArray(params.contents)
          ? params.contents.map(String)
          : [String(params.contents)];
        return { embeddings: texts.map((t) => ({ values: topicVector(t) })) };
      },
    };

    const res = await embedDocumentTexts(["audio quote"], {
      modelsClient: flakyClient,
      dimensions: 4,
      maxRetries: 2,
      baseRetryDelayMs: 5,
    });
    assert.equal(calls, 2);
    assert.equal(res.vectors.length, 1);
  });
});

describe("Reliable indexing pipeline & Atlas Vector Search retrieval", () => {
  it("prevents duplicates, detects updates, reuses chunks, recovers from failure, filters & cascades", async () => {
    let capturedPipeline: unknown[] | null = null;
    const db = createInMemoryVectorDb((pipeline) => {
      capturedPipeline = pipeline;
    });

    const showA = await createPodcast(
      { title: "Signal & Craft", hostName: "Maya", language: "en", tags: [] },
      db
    );
    const showB = await createPodcast(
      { title: "Revenue Lab", hostName: "Sam", language: "en", tags: [] },
      db
    );

    const epA = await createEpisode(
      { podcastId: showA.id, title: "Editing & Quotes", status: "draft", tags: [] },
      db
    );
    const epB = await createEpisode(
      { podcastId: showB.id, title: "B2B Sponsorships", status: "draft", tags: [] },
      db
    );

    const { transcript: trA } = await upsertTranscript(
      {
        episodeId: epA.id,
        sourceFormat: "txt",
        rawText: TIMESTAMPED_TRANSCRIPT,
        language: "en",
      },
      db
    );
    const { transcript: trB } = await upsertTranscript(
      {
        episodeId: epB.id,
        sourceFormat: "txt",
        rawText: PLAIN_TRANSCRIPT,
        language: "en",
      },
      db
    );

    let embedCalls = 0;
    const mockEmbed = makeMockEmbedClient({
      onCall: (texts) => {
        embedCalls += texts.length;
      },
    });

    // 1. Initial indexing embeds all chunks and flips episode status -> "indexed"
    const run1 = await indexTranscript(trA.id, {
      db,
      chunkSizeChars: 260,
      chunkOverlapChars: 40,
      embedOptions: { modelsClient: mockEmbed, model: "gemini-embedding-001", dimensions: 4 },
    });
    assert.equal(run1.status, "indexed");
    assert.equal(run1.embeddedChunks, run1.chunkCount);
    assert.equal((await getEpisodeById(epA.id, db)).status, "indexed");

    // 2. Duplicate indexing run skips work cleanly
    const callsBeforeSkip = embedCalls;
    const run2 = await indexTranscript(trA.id, {
      db,
      chunkSizeChars: 260,
      chunkOverlapChars: 40,
      embedOptions: { modelsClient: mockEmbed, model: "gemini-embedding-001", dimensions: 4 },
    });
    assert.equal(run2.status, "skipped");
    assert.equal(run2.reason, "already_indexed");
    assert.equal(embedCalls, callsBeforeSkip);

    // 3. Index second transcript
    await indexTranscript(trB.id, {
      db,
      chunkSizeChars: 300,
      chunkOverlapChars: 40,
      embedOptions: { modelsClient: mockEmbed, model: "gemini-embedding-001", dimensions: 4 },
    });

    // 4. Semantic search across all episodes returns relevant editing chunks first
    const allHits = await semanticSearchTranscripts(
      { query: "rough cut editing clips", limit: 5, minScore: 0.5 },
      {
        db,
        vectorIndexName: "transcript_vector_index",
        embedOptions: { modelsClient: mockEmbed, model: "gemini-embedding-001", dimensions: 4 },
      }
    );
    assert.ok(allHits.results.length >= 1);
    assert.equal(allHits.results[0].episodeId, epA.id);
    assert.equal(allHits.results[0].podcastTitle, "Signal & Craft");
    assert.ok(capturedPipeline !== null);

    // Verify podcast pre-filter inside $vectorSearch
    const filteredHits = await searchTranscriptChunksByVector(
      l2Normalize(topicVector("sponsor monetization")),
      { podcastId: showB.id, limit: 5, minScore: 0.5 },
      db
    );
    assert.equal(filteredHits.length, 1);
    assert.equal(filteredHits[0].episodeId, epB.id);
    const stage = (capturedPipeline as Array<{ $vectorSearch?: { filter?: Record<string, unknown> } }>)[0].$vectorSearch;
    assert.ok(stage?.filter?.podcastId instanceof ObjectId);

    // 5. Failed re-index preserves old chunks and records failed status
    const beforeChunks = await listChunksByTranscriptId(trA.id, db);
    await updateTranscript(
      trA.id,
      { rawText: `${TIMESTAMPED_TRANSCRIPT}\n[03:00] Maya: Added brand new closing tip on editing checklists.` },
      db
    );
    await assert.rejects(() =>
      indexTranscript(trA.id, {
        db,
        chunkSizeChars: 260,
        chunkOverlapChars: 40,
        embedOptions: {
          modelsClient: makeMockEmbedClient({
            failNext: new ApiError({ message: "Quota hit", status: 429 }),
          }),
          model: "gemini-embedding-001",
          dimensions: 4,
          maxRetries: 0,
        },
      })
    );
    const afterFailChunks = await listChunksByTranscriptId(trA.id, db);
    assert.equal(afterFailChunks.length, beforeChunks.length);

    // 6. Retry recovers and reuses unchanged chunks
    const recovered = await indexTranscript(trA.id, {
      db,
      chunkSizeChars: 260,
      chunkOverlapChars: 40,
      embedOptions: { modelsClient: mockEmbed, model: "gemini-embedding-001", dimensions: 4 },
    });
    assert.equal(recovered.status, "indexed");
    assert.ok(recovered.reusedChunks >= 1);

    // 7. Atlas Vector Search index definition includes ownerId, podcastId & episodeId filter fields
    const def = buildVectorSearchIndexDefinition(768);
    assert.equal(def.fields.length, 4);
    assert.equal(def.fields[0].numDimensions, 768);
    assert.equal(
      def.fields.some((f) => f.type === "filter" && f.path === "ownerId"),
      true
    );

    // 8. Cascade delete cleans up transcript_chunks
    await deleteTranscript(trB.id, db);
    await deleteEpisode(epA.id, db);
    assert.equal(
      await db.collection(MONGODB_COLLECTIONS.transcriptChunks).countDocuments({}),
      0
    );
  });
});

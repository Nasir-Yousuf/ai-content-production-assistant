import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId, type Db } from "mongodb";

import {
  classifyDatabaseError,
  createEpisode,
  createGeneratedAsset,
  createPodcast,
  DatabaseError,
  deleteEpisode,
  deleteGeneratedAsset,
  deletePodcast,
  deleteTranscript,
  getEpisodeById,
  getOverviewStats,
  getPodcastById,
  getTranscriptByEpisodeId,
  getTranscriptById,
  listEpisodes,
  listGeneratedAssets,
  listPodcasts,
  listTranscripts,
  MONGODB_COLLECTIONS,
  parseObjectId,
  scrubMongoSecrets,
  updateEpisode,
  updatePodcast,
  updateTranscript,
  upsertTranscript,
} from "../src/lib/db";
import {
  analyzeTranscriptText,
  TranscriptFileValidationError,
  validateUploadedTranscriptFile,
} from "../src/lib/transcripts/parse";
import {
  createEpisodeSchema,
  createPodcastSchema,
  saveGeneratedAssetSchema,
  TRANSCRIPT_MAX_FILE_BYTES,
  updateEpisodeSchema,
  updatePodcastSchema,
} from "../src/lib/validation";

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
  if ($set) {
    Object.assign(next, $set);
  }
  if ($unset) {
    for (const key of Object.keys($unset)) {
      delete next[key];
    }
  }
  return next;
}

function createInMemoryDb(): Db {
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
    databaseName: "castcraft_test",
    collection(name: string) {
      const rows = getRows(name);
      return {
        async insertOne(doc: Record<string, unknown>) {
          const _id =
            doc._id instanceof ObjectId ? doc._id : new ObjectId();
          rows.push({ ...doc, _id } as DocRecord);
          return { insertedId: _id, acknowledged: true };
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
      };
    },
  } as unknown as Db;
}

const SAMPLE_SRT = `1
00:00:00,000 --> 00:00:04,000
Maya: Welcome back to Signal & Craft! Today we discuss practical podcast workflows.

2
00:00:04,500 --> 00:00:10,000
Daniel: We run one structured transcript pass right after the rough cut finishes.`;

describe("Phase 3 validation & error classification", () => {
  it("validates podcast and episode create/update schemas", () => {
    assert.equal(
      createPodcastSchema.safeParse({ title: "Tech Talk", hostName: "Alex" })
        .success,
      true
    );
    assert.equal(updatePodcastSchema.safeParse({}).success, false);
    assert.equal(updateEpisodeSchema.safeParse({}).success, false);

    assert.equal(
      createEpisodeSchema.safeParse({
        podcastId: "not-an-id",
        title: "EP 1",
      }).success,
      false
    );
  });

  it("validates saveGeneratedAssetSchema against the task output contract", () => {
    const validId = new ObjectId().toHexString();
    assert.equal(
      saveGeneratedAssetSchema.safeParse({
        episodeId: validId,
        generationType: "summary",
        model: "gemini-2.5-flash",
        tone: "professional",
        data: { headline: "Too short" },
      }).success,
      false
    );

    assert.equal(
      saveGeneratedAssetSchema.safeParse({
        episodeId: validId,
        generationType: "summary",
        model: "gemini-2.5-flash",
        tone: "professional",
        data: {
          headline: "Practical Podcast Workflows Explained",
          shortSummary:
            "A concise summary covering how small teams streamline post-production.",
          detailedSummary:
            "This detailed episode summary covers how podcast editing teams run a single structured transcript pass immediately after completing the rough cut.",
          keyTakeaways: ["Run one structured transcript pass after rough cut."],
          topicsCovered: ["Editing workflows"],
        },
      }).success,
      true
    );
  });

  it("scrubs MongoDB URIs and classifies duplicate key & network errors", () => {
    const scrubbed = scrubMongoSecrets(
      "Failed connecting to mongodb+srv://user:secretpass@cluster0.xyz.mongodb.net/db"
    );
    assert.equal(scrubbed.includes("secretpass"), false);
    assert.match(scrubbed, /\[REDACTED_MONGODB_URI\]/);

    assert.equal(
      classifyDatabaseError({ code: 11000 }).code,
      "CONFLICT"
    );
    const connErr = new Error("MongoServerSelectionError: ECONNREFUSED");
    assert.equal(classifyDatabaseError(connErr).code, "CONNECTION_ERROR");
  });

  it("rejects malformed ObjectId strings", () => {
    assert.throws(
      () => parseObjectId("bad-id"),
      (err: unknown) => err instanceof DatabaseError && err.code === "INVALID_ID"
    );
  });
});

describe("Transcript analysis & file upload validation", () => {
  it("detects timestamps and speakers while preserving verbatim content", () => {
    const analysis = analyzeTranscriptText(SAMPLE_SRT, "srt");
    assert.equal(analysis.hasTimestamps, true);
    assert.equal(analysis.speakerLabelsIncluded, true);
    assert.ok(analysis.wordCount > 15);
  });

  it("accepts valid .srt and .json files and rejects bad files", async () => {
    const validSrt = new File([SAMPLE_SRT], "episode-01.srt", {
      type: "application/x-subrip",
    });
    const parsed = await validateUploadedTranscriptFile(validSrt);
    assert.equal(parsed.sourceFormat, "srt");
    assert.ok(parsed.rawText.includes("00:00:00,000 --> 00:00:04,000"));

    const badExt = new File([SAMPLE_SRT], "malware.exe", {
      type: "application/octet-stream",
    });
    await assert.rejects(
      () => validateUploadedTranscriptFile(badExt),
      TranscriptFileValidationError
    );

    const badJson = new File(
      ["{ broken json that is definitely longer than fifty characters in total length"],
      "episode.json",
      { type: "application/json" }
    );
    await assert.rejects(
      () => validateUploadedTranscriptFile(badJson),
      TranscriptFileValidationError
    );

    const oversized = new File(
      [new Uint8Array(TRANSCRIPT_MAX_FILE_BYTES + 1)],
      "huge.txt",
      { type: "text/plain" }
    );
    await assert.rejects(
      () => validateUploadedTranscriptFile(oversized),
      TranscriptFileValidationError
    );
  });
});

describe("Full MongoDB repository CRUD & cascading deletes", () => {
  it("runs complete lifecycle for podcasts, episodes, transcripts, assets & overview stats", async () => {
    const db = createInMemoryDb();

    // Create two podcasts
    const showA = await createPodcast(
      {
        title: "Signal & Craft",
        hostName: "Maya Lin",
        description: "Production workflows",
        language: "en",
        tags: ["podcasting"],
      },
      db
    );
    const showB = await createPodcast(
      {
        title: "Second Show",
        hostName: "Alex Rivera",
        language: "en",
        tags: [],
      },
      db
    );
    assert.equal((await listPodcasts(db)).length, 2);

    // Update podcast & clear optional field
    const updatedShowA = await updatePodcast(
      showA.id,
      { title: "Signal & Craft Weekly", description: null },
      db
    );
    assert.equal(updatedShowA.title, "Signal & Craft Weekly");
    assert.equal(updatedShowA.description, undefined);

    // Reject episode creation for nonexistent podcast
    await assert.rejects(
      () =>
        createEpisode(
          {
            podcastId: new ObjectId().toHexString(),
            title: "Orphan Episode",
            status: "draft",
            tags: [],
          },
          db
        ),
      (err: unknown) => err instanceof DatabaseError && err.code === "NOT_FOUND"
    );

    // Create episode linked to showA
    const ep = await createEpisode(
      {
        podcastId: showA.id,
        title: "EP 01: Transcript Discipline",
        episodeNumber: 1,
        seasonNumber: 1,
        status: "draft",
        tags: ["editing"],
      },
      db
    );
    assert.equal((await getPodcastById(showA.id, db)).episodeCount, 1);

    // Upsert transcript (draft -> transcribed)
    const { transcript, created } = await upsertTranscript(
      {
        episodeId: ep.id,
        sourceFormat: "srt",
        originalFilename: "ep01.srt",
        rawText: SAMPLE_SRT,
        language: "en",
      },
      db
    );
    assert.equal(created, true);
    assert.equal(transcript.hasTimestamps, true);
    assert.equal((await getEpisodeById(ep.id, db)).status, "transcribed");

    // Upsert again replaces existing transcript instead of duplicating
    const replaced = await upsertTranscript(
      {
        episodeId: ep.id,
        sourceFormat: "srt",
        rawText: `${SAMPLE_SRT}\n\n3\n00:00:10,500 --> 00:00:15,000\nMaya: That saves hours every single week.`,
        language: "en",
      },
      db
    );
    assert.equal(replaced.created, false);
    assert.equal((await listTranscripts({ episodeId: ep.id }, db)).length, 1);

    // Edit transcript
    const editedTranscript = await updateTranscript(
      transcript.id,
      { language: "en-US" },
      db
    );
    assert.equal(editedTranscript.language, "en-US");
    assert.equal((await getTranscriptById(transcript.id, db)).id, transcript.id);
    assert.equal((await getTranscriptByEpisodeId(ep.id, db))?.id, transcript.id);

    // Save generated asset linked to episode + transcript
    const asset = await createGeneratedAsset(
      {
        episodeId: ep.id,
        transcriptId: transcript.id,
        generationType: "summary",
        model: "gemini-2.5-flash",
        tone: "professional",
        data: {
          headline: "Practical Podcast Workflows Explained",
          shortSummary:
            "A concise summary covering how small teams streamline post-production.",
          detailedSummary:
            "This detailed episode summary covers how podcast editing teams run a single structured transcript pass immediately after completing the rough cut.",
          keyTakeaways: ["Run one structured transcript pass after rough cut."],
          topicsCovered: ["Editing workflows"],
        },
      },
      db
    );
    assert.equal((await listGeneratedAssets({ episodeId: ep.id }, db)).length, 1);

    // Move episode to showB and verify denormalized podcastId synced on children
    await updateEpisode(ep.id, { podcastId: showB.id }, db);
    const movedTranscript = await getTranscriptById(transcript.id, db);
    assert.equal(movedTranscript.podcastId, showB.id);
    assert.equal((await listEpisodes({ podcastId: showB.id }, db)).length, 1);
    assert.equal((await listEpisodes({ podcastId: showA.id }, db)).length, 0);

    // Overview stats reflect exact persisted counts
    const stats = await getOverviewStats(db);
    assert.deepEqual(stats, {
      podcasts: 2,
      episodes: 1,
      transcripts: 1,
      generatedAssets: 1,
    });

    // Delete single asset
    await deleteGeneratedAsset(asset.id, db);
    assert.equal((await listGeneratedAssets({}, db)).length, 0);

    // Delete transcript reverts episode status transcribed -> draft
    await deleteTranscript(transcript.id, db);
    assert.equal((await getEpisodeById(ep.id, db)).status, "draft");

    // Re-add transcript & asset, then cascade delete showB
    await upsertTranscript(
      { episodeId: ep.id, sourceFormat: "srt", rawText: SAMPLE_SRT, language: "en" },
      db
    );
    await createGeneratedAsset(
      {
        episodeId: ep.id,
        generationType: "youtube_titles",
        model: "gemini-2.5-flash",
        tone: "professional",
        data: {
          titles: [
            { title: "One Transcript Pass That Saves Hours", angle: "practical", rationale: "From transcript." },
            { title: "Fix Your Podcast Editing Workflow Today", angle: "outcome", rationale: "From transcript." },
            { title: "How Small Teams Repurpose Podcasts Faster", angle: "curiosity", rationale: "From transcript." },
          ],
          creativeNote: "Creative titles grounded in transcript.",
        },
      },
      db
    );

    const cascade = await deletePodcast(showB.id, db);
    assert.equal(cascade.deletedEpisodes, 1);
    assert.equal(cascade.deletedTranscripts, 1);
    assert.equal(cascade.deletedAssets, 1);

    // Delete episode path also tested with showA
    const ep2 = await createEpisode(
      { podcastId: showA.id, title: "EP 02", status: "draft", tags: [] },
      db
    );
    await upsertTranscript(
      { episodeId: ep2.id, sourceFormat: "txt", rawText: SAMPLE_SRT, language: "en" },
      db
    );
    const epCascade = await deleteEpisode(ep2.id, db);
    assert.equal(epCascade.deletedTranscripts, 1);
    assert.equal(
      await db.collection(MONGODB_COLLECTIONS.transcripts).countDocuments({}),
      0
    );
  });
});

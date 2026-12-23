import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId, type Db } from "mongodb";

import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSession,
  deleteSessionByToken,
  extractTokenFromCookieHeader,
  getSessionFromToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "../src/lib/auth";
import {
  buildVectorSearchIndexDefinition,
  createEpisode,
  createPodcast,
  DatabaseError,
  getEpisodeById,
  getOverviewStats,
  getPodcastById,
  listEpisodes,
  listPodcasts,
  MONGODB_COLLECTIONS,
  updatePodcast,
} from "../src/lib/db";
import { loginSchema, registerSchema } from "../src/lib/validation";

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
      "$gt" in condition
    ) {
      const target = (condition as { $gt: Date }).$gt;
      if (!(val instanceof Date) || val.getTime() <= target.getTime()) {
        return false;
      }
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

function createInMemoryAuthDb(): Db {
  const store = new Map<string, DocRecord[]>();
  const rowsFor = (name: string) => {
    let rows = store.get(name);
    if (!rows) {
      rows = [];
      store.set(name, rows);
    }
    return rows;
  };
  return {
    databaseName: "castcraft_auth_test",
    collection(name: string) {
      const rows = rowsFor(name);
      return {
        async insertOne(doc: Record<string, unknown>) {
          const _id = doc._id instanceof ObjectId ? doc._id : new ObjectId();
          rows.push({ ...doc, _id } as DocRecord);
          return { insertedId: _id, acknowledged: true };
        },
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
        async countDocuments(filter: Record<string, unknown> = {}) {
          return rows.filter((r) => matchesFilter(r, filter)).length;
        },
        async findOneAndUpdate(
          filter: Record<string, unknown>,
          update: { $set?: Record<string, unknown>; $unset?: Record<string, string> }
        ) {
          const idx = rows.findIndex((r) => matchesFilter(r, filter));
          if (idx === -1) return null;
          const next = { ...rows[idx], ...(update.$set ?? {}) };
          if (update.$unset) {
            for (const key of Object.keys(update.$unset)) delete next[key];
          }
          rows[idx] = next;
          return { ...next };
        },
        async deleteOne(filter: Record<string, unknown>) {
          const idx = rows.findIndex((r) => matchesFilter(r, filter));
          if (idx === -1) return { deletedCount: 0 };
          rows.splice(idx, 1);
          return { deletedCount: 1 };
        },
      };
    },
  } as unknown as Db;
}

describe("Phase 8 authentication & password security", () => {
  it("validates register & login schemas strictly", () => {
    assert.equal(
      registerSchema.safeParse({
        name: "Maya",
        email: "maya@example.com",
        password: "short",
      }).success,
      false
    );
    assert.equal(
      registerSchema.safeParse({
        name: "Maya",
        email: "maya@example.com",
        password: "onlylettersallday",
      }).success,
      false
    );
    assert.equal(
      registerSchema.safeParse({
        name: "Maya",
        email: "MAYA@Example.com",
        password: "StrongPassword123",
      }).success,
      true
    );
    assert.equal(
      loginSchema.safeParse({ email: "not-an-email", password: "x" }).success,
      false
    );
  });

  it("hashes passwords with scrypt and unique salts, verifies constant-time", async () => {
    const h1 = await hashPassword("StrongPassword123");
    const h2 = await hashPassword("StrongPassword123");
    assert.notEqual(h1, h2);
    assert.equal(h1.startsWith("scrypt$"), true);
    assert.equal(await verifyPassword("StrongPassword123", h1), true);
    assert.equal(await verifyPassword("WrongPassword123", h1), false);
    assert.equal(await verifyPassword("StrongPassword123", "badhash"), false);
  });

  it("stores hashed session tokens only, resolves valid session, and revokes on logout", async () => {
    const db = createInMemoryAuthDb();
    const userId = new ObjectId();
    await db.collection(MONGODB_COLLECTIONS.users).insertOne({
      _id: userId,
      name: "Maya Lin",
      email: "maya@example.com",
      passwordHash: "scrypt$hidden$hidden",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const { rawToken, expiresAt } = await createSession(userId, db);
    const stored = await db
      .collection(MONGODB_COLLECTIONS.sessions)
      .findOne({ tokenHash: hashSessionToken(rawToken) });
    assert.ok(stored);
    assert.equal(JSON.stringify(stored).includes(rawToken), false);

    const cookieHeader = buildSessionCookieHeader(rawToken, expiresAt);
    assert.match(cookieHeader, /HttpOnly/i);
    assert.match(cookieHeader, /SameSite=Lax/i);
    assert.equal(extractTokenFromCookieHeader(cookieHeader), rawToken);

    const resolved = await getSessionFromToken(rawToken, db);
    assert.equal(resolved?.id, userId.toHexString());
    assert.equal(resolved?.email, "maya@example.com");
    assert.equal("passwordHash" in (resolved ?? {}), false);

    await deleteSessionByToken(rawToken, db);
    assert.equal(await getSessionFromToken(rawToken, db), null);
    assert.match(buildClearSessionCookieHeader(), /Max-Age=0/i);
  });
});

describe("Phase 8 multi-tenant ownerId isolation", () => {
  it("prevents user B from reading, updating, or attaching to user A's podcasts & episodes", async () => {
    const db = createInMemoryAuthDb();
    const userA = new ObjectId().toHexString();
    const userB = new ObjectId().toHexString();

    const podA = await createPodcast(
      { title: "User A Show", hostName: "Alice", language: "en", tags: [] },
      db,
      userA
    );
    const epA = await createEpisode(
      { podcastId: podA.id, title: "Private Ep", status: "draft", tags: [] },
      db,
      userA
    );

    assert.equal((await listPodcasts(db, userA)).length, 1);
    assert.equal((await listPodcasts(db, userB)).length, 0);
    assert.equal((await listEpisodes({ ownerId: userB }, db)).length, 0);

    await assert.rejects(
      () => getPodcastById(podA.id, db, userB),
      (err: unknown) => err instanceof DatabaseError && err.code === "NOT_FOUND"
    );
    await assert.rejects(
      () => getEpisodeById(epA.id, db, userB),
      (err: unknown) => err instanceof DatabaseError && err.code === "NOT_FOUND"
    );
    await assert.rejects(
      () => updatePodcast(podA.id, { title: "Hijacked" }, db, userB),
      (err: unknown) => err instanceof DatabaseError && err.code === "NOT_FOUND"
    );
    await assert.rejects(
      () =>
        createEpisode(
          { podcastId: podA.id, title: "Injected Ep", status: "draft", tags: [] },
          db,
          userB
        ),
      (err: unknown) => err instanceof DatabaseError && err.code === "NOT_FOUND"
    );

    const statsA = await getOverviewStats(db, userA);
    const statsB = await getOverviewStats(db, userB);
    assert.equal(statsA.podcasts, 1);
    assert.equal(statsB.podcasts, 0);

    const def = buildVectorSearchIndexDefinition(768);
    assert.equal(
      def.fields.some((f) => f.type === "filter" && f.path === "ownerId"),
      true
    );
  });
});

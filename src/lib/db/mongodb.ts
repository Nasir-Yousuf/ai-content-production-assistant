import "server-only";

import { MongoClient, type Db, type MongoClientOptions } from "mongodb";

import { getServerEnv } from "@/lib/config/env";
import { createDatabaseNotConfiguredError } from "@/lib/db/errors";
import { ensureDatabaseIndexes } from "@/lib/db/indexes";

interface MongoGlobalCache {
  clientPromise: Promise<MongoClient> | null;
  uri: string | null;
}

declare global {
  var __castcraftMongoCache: MongoGlobalCache | undefined;
}

const DEFAULT_CLIENT_OPTIONS: MongoClientOptions = {
  maxPoolSize: 10,
  minPoolSize: 0,
  serverSelectionTimeoutMS: 5000,
  connectTimeoutMS: 10000,
};

function getGlobalCache(): MongoGlobalCache {
  if (!globalThis.__castcraftMongoCache) {
    globalThis.__castcraftMongoCache = { clientPromise: null, uri: null };
  }
  return globalThis.__castcraftMongoCache;
}

/**
 * Checks whether a MongoDB Atlas connection string is configured.
 */
export function isMongoConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.MONGODB_URI);
}

/**
 * Returns a pooled MongoClient promise suitable for Next.js serverless runtimes.
 * In development, the promise is cached on globalThis to prevent connection leaks
 * across Hot Module Replacement (HMR) reloads.
 */
export function getMongoClient(): Promise<MongoClient> {
  const env = getServerEnv();

  if (!env.MONGODB_URI) {
    return Promise.reject(createDatabaseNotConfiguredError());
  }

  const cache = getGlobalCache();

  if (cache.clientPromise && cache.uri === env.MONGODB_URI) {
    return cache.clientPromise;
  }

  const client = new MongoClient(env.MONGODB_URI, DEFAULT_CLIENT_OPTIONS);
  const connectionPromise = client.connect().catch((error: unknown) => {
    // Clear failed promise so subsequent calls can retry cleanly.
    if (cache.clientPromise === connectionPromise) {
      cache.clientPromise = null;
      cache.uri = null;
    }
    throw error;
  });

  cache.clientPromise = connectionPromise;
  cache.uri = env.MONGODB_URI;

  return connectionPromise;
}

/**
 * Returns the configured application database instance.
 */
export async function getDatabase(databaseName?: string): Promise<Db> {
  const env = getServerEnv();
  const client = await getMongoClient();
  return client.db(databaseName ?? env.MONGODB_DB_NAME);
}

/**
 * Returns the configured database instance after ensuring Phase 3 indexes exist.
 */
export async function getInitializedDatabase(databaseName?: string): Promise<Db> {
  const db = await getDatabase(databaseName);
  await ensureDatabaseIndexes(db);
  return db;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

export interface RateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  maxEntries?: number;
}

interface Bucket {
  timestamps: number[];
}

/**
 * Lightweight single-instance sliding-window rate limiter.
 *
 * Note: Suitable as basic request protection for local/single-instance Phase 2.
 * Multi-region serverless deployments should pair this with a distributed store
 * (e.g., Upstash Redis / Vercel WAF) and authentication.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const maxEntries = options.maxEntries ?? 2000;
  const buckets = new Map<string, Bucket>();

  function prune(now: number) {
    const cutoff = now - options.windowMs;
    for (const [key, bucket] of buckets) {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      if (bucket.timestamps.length === 0) {
        buckets.delete(key);
      }
    }
    if (buckets.size > maxEntries) {
      const excess = buckets.size - maxEntries;
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }

  return {
    check(identifier: string, now = Date.now()): RateLimitResult {
      const cutoff = now - options.windowMs;
      let bucket = buckets.get(identifier);

      if (bucket) {
        bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      } else {
        if (buckets.size >= maxEntries) {
          prune(now);
        }
        bucket = { timestamps: [] };
        buckets.set(identifier, bucket);
      }

      if (bucket.timestamps.length >= options.maxRequests) {
        const oldest = bucket.timestamps[0] ?? now;
        const resetAtMs = oldest + options.windowMs;
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((resetAtMs - now) / 1000)
        );
        return {
          allowed: false,
          remaining: 0,
          resetAtMs,
          retryAfterSeconds,
        };
      }

      bucket.timestamps.push(now);
      const oldest = bucket.timestamps[0] ?? now;
      return {
        allowed: true,
        remaining: Math.max(0, options.maxRequests - bucket.timestamps.length),
        resetAtMs: oldest + options.windowMs,
        retryAfterSeconds: 0,
      };
    },
    reset() {
      buckets.clear();
    },
  };
}

/**
 * Shared route-level rate limiter for POST /api/generate (20 requests / minute / client IP).
 */
export const generateApiRateLimiter = createRateLimiter({
  maxRequests: 20,
  windowMs: 60_000,
});

/**
 * Stricter rate limiter for auth endpoints (10 attempts / 15 minutes / client IP).
 */
export const authApiRateLimiter = createRateLimiter({
  maxRequests: 10,
  windowMs: 15 * 60_000,
});

/**
 * Rate limiter for embedding/indexing endpoints (12 requests / minute / client IP).
 */
export const indexingApiRateLimiter = createRateLimiter({
  maxRequests: 12,
  windowMs: 60_000,
});

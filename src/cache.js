import { createClient } from "redis";
import { config } from "./config.js";

const memoryStore = new Map();

const stats = {
  hits: 0,
  misses: 0,
  sets: 0,
  stale: 0,
  bypasses: 0,
  clears: 0,
  deletes: 0,
  errors: 0
};

let redisClient;
let redisReady = false;
let redisInitPromise;

function useRedis() {
  return config.cacheDriver === "redis" && Boolean(config.redisUrl);
}

function redisKey(key) {
  return `${config.redisKeyPrefix}:${key}`;
}

async function initRedis() {
  if (!useRedis()) return null;
  if (redisReady) return redisClient;
  if (redisInitPromise) return redisInitPromise;

  redisClient = createClient({ url: config.redisUrl });
  redisClient.on("error", () => {
    redisReady = false;
    stats.errors += 1;
  });

  redisInitPromise = redisClient.connect()
    .then(() => {
      redisReady = true;
      return redisClient;
    })
    .catch(() => {
      redisReady = false;
      stats.errors += 1;
      return null;
    });

  return redisInitPromise;
}

export async function getCached(key) {
  if (useRedis()) {
    const client = await initRedis();
    if (client) {
      const value = await client.get(redisKey(key));
      if (value) {
        stats.hits += 1;
        try {
          return JSON.parse(value);
        } catch {
          stats.errors += 1;
          await client.del(redisKey(key));
          return undefined;
        }
      }
      stats.misses += 1;
      return undefined;
    }
  }

  const hit = memoryStore.get(key);
  if (!hit) {
    stats.misses += 1;
    return undefined;
  }

  if (Date.now() > hit.expiresAt) {
    memoryStore.delete(key);
    stats.stale += 1;
    stats.misses += 1;
    return undefined;
  }

  hit.hits += 1;
  hit.lastAccessedAt = Date.now();
  stats.hits += 1;
  return hit.value;
}

export async function setCached(key, value, ttlMs) {
  if (useRedis()) {
    const client = await initRedis();
    if (client) {
      await client.set(redisKey(key), JSON.stringify(value), {
        PX: Math.max(Number(ttlMs), 1000)
      });
      stats.sets += 1;
      return value;
    }
  }

  const now = Date.now();
  memoryStore.set(key, {
    value,
    createdAt: now,
    expiresAt: now + ttlMs,
    ttlMs,
    hits: 0,
    lastAccessedAt: now
  });
  stats.sets += 1;
  return value;
}

export async function clearCache() {
  if (useRedis()) {
    const client = await initRedis();
    if (client) {
      const keys = await client.keys(redisKey("*"));
      if (keys.length > 0) await client.del(keys);
      stats.clears += 1;
      stats.deletes += keys.length;
      return keys.length;
    }
  }

  const count = memoryStore.size;
  memoryStore.clear();
  stats.clears += 1;
  stats.deletes += count;
  return count;
}

export function recordCacheBypass() {
  stats.bypasses += 1;
}

export async function pruneExpired() {
  if (useRedis()) return 0;

  const now = Date.now();
  let deleted = 0;
  for (const [key, entry] of memoryStore.entries()) {
    if (now > entry.expiresAt) {
      memoryStore.delete(key);
      deleted += 1;
    }
  }
  stats.stale += deleted;
  stats.deletes += deleted;
  return deleted;
}

export async function getCacheStats({ includeEntries = true } = {}) {
  await pruneExpired();
  const now = Date.now();
  const entries = includeEntries && !useRedis()
    ? [...memoryStore.entries()].map(([key, entry]) => ({
      key,
      ttlMs: entry.ttlMs,
      hits: entry.hits,
      createdAt: new Date(entry.createdAt).toISOString(),
      expiresAt: new Date(entry.expiresAt).toISOString(),
      lastAccessedAt: new Date(entry.lastAccessedAt).toISOString(),
      remainingTtlMs: Math.max(entry.expiresAt - now, 0)
    }))
    : [];

  return {
    enabled: true,
    driver: useRedis() ? "redis" : "memory",
    redisReady,
    size: useRedis() ? null : memoryStore.size,
    defaultTtlMs: config.cacheTtlMs,
    stats: { ...stats },
    entries
  };
}

export const config = {
  projectName: process.env.PROJECT_NAME ?? "ESPN Football Scraper",
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? "0.0.0.0",
  corsOrigin: process.env.CORS_ORIGIN ?? "*",
  espnRegion: process.env.ESPN_REGION ?? "in",
  espnLang: process.env.ESPN_LANG ?? "en",
  cacheTtlMs: Number(process.env.ESPN_CACHE_TTL_MS ?? 5 * 60 * 1000),
  requestTimeoutMs: Number(process.env.ESPN_TIMEOUT_MS ?? 15 * 1000),
  cacheDriver: process.env.CACHE_DRIVER ?? (process.env.REDIS_URL ? "redis" : "memory"),
  redisUrl: process.env.REDIS_URL ?? "",
  redisKeyPrefix: process.env.REDIS_KEY_PREFIX ?? "espn-football-scraper",
  logFormat: process.env.LOG_FORMAT ?? "combined"
};

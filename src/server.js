import "dotenv/config";
import compression from "compression";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { config } from "./config.js";
import { clearCache, getCacheStats, pruneExpired } from "./cache.js";
import { UpstreamForbiddenError } from "./errors.js";
import { router } from "./routes.js";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", true);

app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));
app.use(cors({
  origin: config.corsOrigin === "*" ? "*" : config.corsOrigin.split(",").map((origin) => origin.trim()),
  methods: ["GET", "HEAD", "POST", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  maxAge: 86400
}));
app.options("*", cors());
app.use(compression());
app.use(express.json({ limit: "1mb" }));
app.use(morgan(config.logFormat));

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  next();
});

app.use(async (req, res, next) => {
  const before = (await getCacheStats({ includeEntries: false })).stats;
  const sendJson = res.json.bind(res);

  res.json = async (body) => {
    const after = (await getCacheStats({ includeEntries: false })).stats;
    res.setHeader("X-Cache-Hits", String(after.hits - before.hits));
    res.setHeader("X-Cache-Misses", String(after.misses - before.misses));
    res.setHeader("X-Cache-Sets", String(after.sets - before.sets));
    res.setHeader("X-Cache-Bypasses", String(after.bypasses - before.bypasses));
    return sendJson(body);
  };

  next();
});

app.get("/", (_req, res) => {
  res.json({
    service: config.projectName,
    baseUrl: "http://localhost:3000",
    notes: [
      "This API is football-only, so routes do not need a /football prefix.",
      "Use competition slugs like eng.1, esp.1, uefa.champions, ind.1 in league routes.",
      "Use /api/competitions to discover available competitions.",
      "Use /api/competitions?info={competition_id_or_slug} for one competition's full info."
    ],
    endpoints: {
      health: "GET /api/health",
      competitions: {
        list: "GET /api/competitions?limit=20",
        infoByQuery: "GET /api/competitions?info=eng.1",
        infoByPath: "GET /api/competitions/eng.1",
        responseFields: ["id", "name", "slug", "season"]
      },
      competitionData: {
        leagueInfo: "GET /api/:league",
        scores: "GET /api/:league/scores?dates=YYYYMMDD",
        fixtures: "GET /api/:league/fixtures?dates=YYYYMMDD",
        results: "GET /api/:league/results?dates=YYYYMMDD",
        teams: "GET /api/:league/teams",
        teamInfo: "GET /api/:league/teams/:teamId",
        table: "GET /api/:league/table?season=2025",
        images: "GET /api/:league/images?dates=YYYYMMDD",
        overview: "GET /api/:league/overview?dates=YYYYMMDD&season=2025"
      },
      currentMatches: {
        allToday: "GET /api/matches/today",
        live: "GET /api/matches/live",
        fixtures: "GET /api/matches/fixtures",
        results: "GET /api/matches/results",
        scoresAlias: "GET /api/scores",
        liveAlias: "GET /api/live",
        exactLeagues: "GET /api/matches/live?leagues=eng.1,esp.1,ita.1",
        byDate: "GET /api/matches?dates=YYYYMMDD"
      },
      cache: {
        stats: "GET /api/cache",
        clear: "POST /api/cache/clear or DELETE /api/cache",
        bypass: "Add ?fresh=true to any ESPN data endpoint",
        customTtl: "Add ?ttl=60000 to cache that endpoint response for 60 seconds"
      }
    },
    examples: [
      "/api/competitions?limit=20",
      "/api/competitions?limit=20&fresh=true",
      "/api/competitions?info=eng.1",
      "/api/matches/live",
      "/api/matches/today?leagues=eng.1,esp.1,ita.1",
      "/api/scores?dates=20260510",
      "/api/eng.1/scores?dates=20260510",
      "/api/eng.1/table?season=2025",
      "/api/eng.1/teams/359",
      "/api/eng.1/overview?dates=20260510&season=2025",
      "/api/cache"
    ]
  });
});

app.get("/api/cache", async (_req, res) => {
  res.json(await getCacheStats());
});

app.post("/api/cache/prune", async (_req, res) => {
  const deleted = await pruneExpired();
  res.json({ ok: true, deleted, cache: await getCacheStats() });
});

app.post("/api/cache/clear", async (_req, res) => {
  const deleted = await clearCache();
  res.json({ ok: true, deleted, message: "Cache cleared." });
});

app.delete("/api/cache", async (_req, res) => {
  const deleted = await clearCache();
  res.json({ ok: true, deleted, message: "Cache cleared." });
});

app.use("/api", router);

app.use((_req, _res, next) => {
  const error = new Error("Route not found.");
  error.status = 404;
  next(error);
});

app.use((error, _req, res, _next) => {
  const status = error.status ?? 500;
  const payload = {
    ok: false,
    error: {
      name: error.name ?? "Error",
      message: error.message ?? "Unexpected server error."
    }
  };

  if (error.upstreamStatus) payload.error.upstreamStatus = error.upstreamStatus;
  if (error.url) payload.error.url = error.url;
  if (error.details) payload.error.details = error.details;
  if (error instanceof UpstreamForbiddenError) {
    payload.error.hint = "Try again later, reduce request frequency, or use endpoints backed by ESPN JSON APIs instead of WAF-protected HTML pages.";
  }

  res.status(status).json(payload);
});

app.listen(config.port, config.host, () => {
  console.log(`${config.projectName} listening on http://${config.host}:${config.port}`);
});

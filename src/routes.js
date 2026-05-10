import express from "express";
import { core, followRef, site, web } from "./espnClient.js";
import {
  collectImages,
  normalizeLeague,
  normalizeScoreboard,
  normalizeStandings,
  normalizeTeam
} from "./normalizers.js";
import { NotFoundError } from "./errors.js";

export const router = express.Router();

const pageLimit = (value, fallback = 250) => Math.min(Math.max(Number(value ?? fallback), 1), 1000);
const DEFAULT_SCORE_LEAGUES = [
  "eng.1",
  "esp.1",
  "ita.1",
  "ger.1",
  "fra.1",
  "uefa.champions",
  "uefa.europa",
  "uefa.europa.conf",
  "usa.1",
  "ind.1",
  "fifa.world",
  "fifa.worldq.afc",
  "fifa.worldq.uefa",
  "fifa.worldq.caf",
  "fifa.worldq.concacaf",
  "fifa.worldq.conmebol"
];

function cacheOptions(req) {
  return {
    cache: req.query.fresh !== "true",
    ttlMs: req.query.ttl ? Number(req.query.ttl) : undefined
  };
}

function leagueSlugFromRef(ref) {
  return ref?.match(/\/leagues\/([^?]+)/)?.[1] ?? null;
}

function todayDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Katmandu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}${values.month}${values.day}`;
}

function requestedLeagues(req) {
  if (req.query.leagues) {
    return String(req.query.leagues)
      .split(",")
      .map((league) => league.trim())
      .filter(Boolean);
  }
  return DEFAULT_SCORE_LEAGUES.slice(0, pageLimit(req.query.leagueLimit, DEFAULT_SCORE_LEAGUES.length));
}

function matchState(event) {
  return event.status?.type?.state ?? null;
}

function summarizeMatchup(event) {
  const home = event.competitors.find((competitor) => competitor.homeAway === "home");
  const away = event.competitors.find((competitor) => competitor.homeAway === "away");

  const summarizeTeam = (competitor) => {
    if (!competitor) return null;
    return {
      id: competitor.team?.id ?? competitor.id ?? null,
      name: competitor.team?.displayName ?? competitor.team?.name ?? null,
      shortName: competitor.team?.shortDisplayName ?? null,
      abbreviation: competitor.team?.abbreviation ?? null,
      logo: competitor.team?.logo?.href ?? null,
      score: competitor.score,
      winner: competitor.winner
    };
  };

  return {
    home: summarizeTeam(home),
    away: summarizeTeam(away),
    displayName: home && away
      ? `${home.team?.displayName ?? home.team?.name} vs ${away.team?.displayName ?? away.team?.name}`
      : event.name
  };
}

async function aggregateScoreboards(req, state) {
  const options = cacheOptions(req);
  const dates = req.query.dates ?? todayDate();
  const leagues = requestedLeagues(req);
  const eventLimit = pageLimit(req.query.limit, 1000);

  const results = await Promise.allSettled(
    leagues.map(async (league) => {
      const payload = await site(`/${league}/scoreboard`, {
        dates,
        seasontype: req.query.seasontype
      }, options);
      const board = normalizeScoreboard(payload);
      const competition = board.leagues[0] ?? { slug: league };
      const events = board.events
        .filter((event) => !state || matchState(event) === state)
        .map((event) => ({
          ...event,
          matchup: summarizeMatchup(event),
          competition: {
            id: competition.id ?? null,
            name: competition.name ?? null,
            slug: competition.slug ?? league,
            logo: competition.logo?.href ?? null
          }
        }));

      return {
        league,
        competition,
        eventCount: events.length,
        events
      };
    })
  );

  const fulfilled = results
    .filter((result) => result.status === "fulfilled")
    .map((result) => result.value);
  const failed = results
    .map((result, index) => ({ result, league: leagues[index] }))
    .filter(({ result }) => result.status === "rejected")
    .map(({ result, league }) => ({
      league,
      message: result.reason?.message ?? "Failed to fetch league scoreboard."
    }));

  const events = fulfilled
    .flatMap((item) => item.events)
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .slice(0, eventLimit);

  return {
    dates,
    state: state ?? "all",
    leagueCount: leagues.length,
    eventCount: events.length,
    leagues: fulfilled.map((item) => ({
      league: item.league,
      competition: {
        id: item.competition.id ?? null,
        name: item.competition.name ?? null,
        slug: item.competition.slug ?? item.league,
        logo: item.competition.logo?.href ?? null
      },
      eventCount: item.eventCount
    })),
    events,
    errors: failed
  };
}

function conciseCompetition(competition) {
  const season = competition.season ? {
    year: competition.season.year ?? null,
    displayName: competition.season.displayName ?? competition.season.name ?? null,
    startDate: competition.season.startDate ?? null,
    endDate: competition.season.endDate ?? null
  } : null;

  return {
    id: competition.id,
    name: competition.name,
    slug: competition.slug,
    season,
    logo: competition.logo?.href ?? null
  };
}

async function getTeams(league, options) {
  const payload = await site(`/${league}/teams`, undefined, options);
  const leagueInfo = payload?.sports?.[0]?.leagues?.[0];
  const teams = (leagueInfo?.teams ?? []).map((entry) => normalizeTeam(entry.team ?? entry));
  return {
    raw: payload,
    league: normalizeLeague(leagueInfo, league),
    count: teams.length,
    teams
  };
}

async function getTable(league, query, options) {
  const payload = await web(`/${league}/standings`, {
    season: query.season,
    seasontype: query.seasontype
  }, options);
  return {
    raw: payload,
    table: normalizeStandings(payload)
  };
}

async function listCompetitionRefs(limit = 1000, options) {
  const payload = await core("/leagues", { limit }, options);
  return (payload.items ?? [])
    .map((item) => ({
      slug: leagueSlugFromRef(item.$ref),
      apiRef: item.$ref?.replace("http://", "https://") ?? null
    }))
    .filter((item) => item.slug && item.apiRef);
}

async function getCompetitionInfo(identifier, options) {
  if (!identifier) {
    throw new NotFoundError("Provide a competition id or slug using ?info=eng.1 or ?info=700.");
  }

  const refs = await listCompetitionRefs(1000, options);
  const slugHit = refs.find((item) => item.slug === identifier);
  if (slugHit) return normalizeLeague(await followRef(slugHit.apiRef, options), slugHit.slug);

  const chunkSize = 25;
  for (let index = 0; index < refs.length; index += chunkSize) {
    const chunk = refs.slice(index, index + chunkSize);
    const details = await Promise.all(
      chunk.map(async (item) => normalizeLeague(await followRef(item.apiRef, options), item.slug))
    );
    const found = details.find((competition) => (
      competition.id === identifier ||
      competition.uid === identifier ||
      competition.slug === identifier
    ));
    if (found) return found;
  }

  throw new NotFoundError("Competition not found.", { identifier });
}

router.get("/health", (_req, res) => {
  res.json({ ok: true, service: "espn-football-api" });
});

function leagueEndpoints(slug) {
  return {
    scores: `/api/${slug}/scores`,
    fixtures: `/api/${slug}/fixtures`,
    results: `/api/${slug}/results`,
    teams: `/api/${slug}/teams`,
    table: `/api/${slug}/table`,
    images: `/api/${slug}/images`,
    overview: `/api/${slug}/overview`
  };
}

router.get("/competitions", async (req, res, next) => {
  try {
    if (req.query.info) {
      const competition = await getCompetitionInfo(String(req.query.info), cacheOptions(req));
      res.json({
        competition,
        endpoints: leagueEndpoints(competition.slug)
      });
      return;
    }

    const limit = pageLimit(req.query.limit);
    const options = cacheOptions(req);
    const refs = await listCompetitionRefs(limit, options);
    const competitions = await Promise.all(
      refs.map(async (competition) => conciseCompetition(
        normalizeLeague(await followRef(competition.apiRef, options), competition.slug)
      ))
    );

    res.json({
      source: "ESPN football competitions",
      count: competitions.length,
      competitions
    });
  } catch (error) {
    next(error);
  }
});

router.get("/competitions/:competitionId", async (req, res, next) => {
  try {
    const competition = await getCompetitionInfo(req.params.competitionId, cacheOptions(req));
    res.json({
      competition,
      endpoints: leagueEndpoints(competition.slug)
    });
  } catch (error) {
    next(error);
  }
});

router.get("/matches", async (req, res, next) => {
  try {
    res.json(await aggregateScoreboards(req));
  } catch (error) {
    next(error);
  }
});

router.get("/matches/today", async (req, res, next) => {
  try {
    res.json(await aggregateScoreboards(req));
  } catch (error) {
    next(error);
  }
});

router.get("/matches/live", async (req, res, next) => {
  try {
    res.json(await aggregateScoreboards(req, "in"));
  } catch (error) {
    next(error);
  }
});

router.get("/matches/fixtures", async (req, res, next) => {
  try {
    res.json(await aggregateScoreboards(req, "pre"));
  } catch (error) {
    next(error);
  }
});

router.get("/matches/results", async (req, res, next) => {
  try {
    res.json(await aggregateScoreboards(req, "post"));
  } catch (error) {
    next(error);
  }
});

router.get("/scores", async (req, res, next) => {
  try {
    res.json(await aggregateScoreboards(req));
  } catch (error) {
    next(error);
  }
});

router.get("/live", async (req, res, next) => {
  try {
    res.json(await aggregateScoreboards(req, "in"));
  } catch (error) {
    next(error);
  }
});

router.use("/football", (req, res) => {
  const target = `/api${req.originalUrl.replace(/^\/api\/football/, "")}`;
  res.redirect(301, target);
});

router.get("/footall/competitions", (req, res) => {
  const query = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
  res.redirect(301, `/api/competitions${query}`);
});

router.get("/:league", async (req, res, next) => {
  try {
    const payload = await core(`/leagues/${req.params.league}`, undefined, cacheOptions(req));
    res.json({ competition: normalizeLeague(payload) });
  } catch (error) {
    next(error);
  }
});

router.get("/:league/overview", async (req, res, next) => {
  try {
    const options = cacheOptions(req);
    const [competitionPayload, scoreboardPayload, teamsPayload, tablePayload] = await Promise.all([
      core(`/leagues/${req.params.league}`, undefined, options),
      site(`/${req.params.league}/scoreboard`, {
        dates: req.query.dates,
        seasontype: req.query.seasontype,
        limit: req.query.limit
      }, options),
      getTeams(req.params.league, options),
      getTable(req.params.league, req.query, options)
    ]);

    const competition = normalizeLeague(competitionPayload, req.params.league);
    const scoreboard = normalizeScoreboard(scoreboardPayload);
    const fixtures = normalizeScoreboard(scoreboardPayload, "pre");
    const results = normalizeScoreboard(scoreboardPayload, "post");
    const images = [
      ...collectImages({ leagues: [competition] }),
      ...collectImages(scoreboardPayload),
      ...collectImages(teamsPayload.raw),
      ...collectImages(tablePayload.raw)
    ].filter((image, index, list) => (
      list.findIndex((item) => item.href === image.href) === index
    ));

    res.json({
      competition,
      teams: {
        count: teamsPayload.count,
        teams: teamsPayload.teams
      },
      table: tablePayload.table,
      scores: scoreboard,
      fixtures,
      results,
      images: {
        count: images.length,
        images
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:league/scores", async (req, res, next) => {
  try {
    const payload = await site(`/${req.params.league}/scoreboard`, {
      dates: req.query.dates,
      seasontype: req.query.seasontype,
      limit: req.query.limit
    }, cacheOptions(req));
    res.json(normalizeScoreboard(payload));
  } catch (error) {
    next(error);
  }
});

router.get("/:league/fixtures", async (req, res, next) => {
  try {
    const payload = await site(`/${req.params.league}/scoreboard`, {
      dates: req.query.dates,
      seasontype: req.query.seasontype,
      limit: req.query.limit
    }, cacheOptions(req));
    res.json(normalizeScoreboard(payload, "pre"));
  } catch (error) {
    next(error);
  }
});

router.get("/:league/results", async (req, res, next) => {
  try {
    const payload = await site(`/${req.params.league}/scoreboard`, {
      dates: req.query.dates,
      seasontype: req.query.seasontype,
      limit: req.query.limit
    }, cacheOptions(req));
    res.json(normalizeScoreboard(payload, "post"));
  } catch (error) {
    next(error);
  }
});

router.get("/:league/teams", async (req, res, next) => {
  try {
    const teams = await getTeams(req.params.league, cacheOptions(req));
    res.json({
      league: teams.league,
      count: teams.count,
      teams: teams.teams
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:league/teams/:teamId", async (req, res, next) => {
  try {
    const payload = await site(`/${req.params.league}/teams/${req.params.teamId}`, undefined, cacheOptions(req));
    if (!payload?.team) throw new NotFoundError("Team not found.", req.params);
    res.json({
      team: normalizeTeam(payload.team),
      record: payload.team.record ?? null,
      defaultLeague: normalizeLeague(payload.team.defaultLeague),
      nextEvent: payload.team.nextEvent ?? [],
      standingSummary: payload.team.standingSummary ?? null
    });
  } catch (error) {
    next(error);
  }
});

async function sendTable(req, res, next) {
  try {
    const table = await getTable(req.params.league, req.query, cacheOptions(req));
    res.json(table.table);
  } catch (error) {
    next(error);
  }
}

router.get("/:league/table", sendTable);
router.get("/:league/standings", sendTable);

router.get("/:league/images", async (req, res, next) => {
  try {
    const [competition, scoreboard, teams, table] = await Promise.all([
      core(`/leagues/${req.params.league}`, undefined, cacheOptions(req)),
      site(`/${req.params.league}/scoreboard`, { dates: req.query.dates }, cacheOptions(req)),
      site(`/${req.params.league}/teams`, undefined, cacheOptions(req)),
      web(`/${req.params.league}/standings`, {
        season: req.query.season,
        seasontype: req.query.seasontype
      }, cacheOptions(req))
    ]);
    const images = [
      ...collectImages({ leagues: [competition] }),
      ...collectImages(scoreboard),
      ...collectImages(teams),
      ...collectImages(table)
    ].filter((image, index, list) => (
      list.findIndex((item) => item.href === image.href) === index
    ));
    res.json({ count: images.length, images });
  } catch (error) {
    next(error);
  }
});

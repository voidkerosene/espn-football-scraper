# ESPN Football Scraper

Node.js web API for ESPN football/soccer data: competitions, live/current matches, scores, fixtures, results, teams, team info, club logos, league logos, image assets, and tables.

ESPN pages can return AWS WAF JavaScript challenges to server-side HTML requests. This project uses ESPN JSON endpoints where available and returns clean JSON errors when ESPN blocks an upstream request.

## Features

- Football-only API with short routes like `/api/competitions` and `/api/eng.1/scores`
- Live/current match aggregation across multiple leagues
- Normalized match `matchup` objects with home/away names, scores, and logos
- League and club logo support
- CORS, Helmet security headers, request timeouts, and browser-like ESPN headers
- Cache support with in-memory default and optional Redis
- Docker and Docker Compose files for deployment

## Setup

```bash
npm install
cp .env.example .env
npm start
```

Default URL: `http://localhost:3000`

For development:

```bash
npm run dev
```

For a quick syntax check:

```bash
npm run check
```

## Environment

```env
PROJECT_NAME="ESPN Football Scraper"
NODE_ENV=development
PORT=3000
HOST=0.0.0.0
CORS_ORIGIN=*
LOG_FORMAT=combined

ESPN_REGION=in
ESPN_LANG=en
ESPN_CACHE_TTL_MS=300000
ESPN_TIMEOUT_MS=15000

CACHE_DRIVER=memory
REDIS_URL=
REDIS_KEY_PREFIX=espn-football-scraper
```

Use Redis by setting:

```env
CACHE_DRIVER=redis
REDIS_URL=redis://localhost:6379
```

## Docker

```bash
docker build -t espn-football-scraper .
docker run -p 3000:3000 --env-file .env espn-football-scraper
```

With Redis:

```bash
docker compose up --build
```

## Endpoints

```text
GET    /
GET    /api/health

GET    /api/competitions?limit=250
GET    /api/competitions?info=eng.1
GET    /api/competitions/eng.1

GET    /api/matches?dates=YYYYMMDD
GET    /api/matches/today
GET    /api/matches/live
GET    /api/matches/fixtures
GET    /api/matches/results
GET    /api/scores
GET    /api/live

GET    /api/:league
GET    /api/:league/scores?dates=YYYYMMDD
GET    /api/:league/fixtures?dates=YYYYMMDD
GET    /api/:league/results?dates=YYYYMMDD
GET    /api/:league/teams
GET    /api/:league/teams/:teamId
GET    /api/:league/table?season=2025
GET    /api/:league/images?dates=YYYYMMDD
GET    /api/:league/overview?dates=YYYYMMDD&season=2025

GET    /api/cache
POST   /api/cache/prune
POST   /api/cache/clear
DELETE /api/cache
```

Example league slugs: `eng.1`, `esp.1`, `ger.1`, `ita.1`, `fra.1`, `uefa.champions`, `ind.1`.

## Examples

```bash
curl "http://localhost:3000/"
curl "http://localhost:3000/api/competitions?limit=20"
curl "http://localhost:3000/api/competitions?info=eng.1"
curl "http://localhost:3000/api/matches/live"
curl "http://localhost:3000/api/matches/today?leagues=eng.1,esp.1,ita.1"
curl "http://localhost:3000/api/scores?dates=20260510"
curl "http://localhost:3000/api/eng.1/scores?dates=20260510"
curl "http://localhost:3000/api/eng.1/table?season=2025"
curl "http://localhost:3000/api/eng.1/teams/359"
curl "http://localhost:3000/api/eng.1/overview?dates=20260510&season=2025"
curl "http://localhost:3000/api/cache"
```

## Cache

Add `?fresh=true` to bypass cache for any ESPN data endpoint.

Add `?ttl=60000` to set cache TTL in milliseconds for that request.

Cache debug headers:

```text
X-Cache-Hits
X-Cache-Misses
X-Cache-Sets
X-Cache-Bypasses
```

## GitHub Upload

```bash
git init
git add .
git commit -m "Initial ESPN Football Scraper API"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/espn-football-scraper.git
git push -u origin main
```

## Notes

- CORS is enabled for `GET`, `HEAD`, `POST`, `DELETE`, and `OPTIONS`.
- The old `/api/football/...` routes redirect to the shorter routes.
- Do not commit `.env`; use `.env.example` for public config defaults.
- Check ESPN's terms and robots policies before public or commercial usage.

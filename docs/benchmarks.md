# Benchmarks

Measured numbers only (`docs/prd.md` §8): every figure here comes from a script in
`benchmarks/` (or the risk engine's own benchmark), run on the machine below, and can be
reproduced with the commands given. They describe this laptop, not the deployed site: a free
Render instance has a fraction of this CPU, and the database there is across a network.

**Machine:** AMD Ryzen 7 5800H (8 cores, 16 threads), 16 GB RAM, Windows 11, Node 22.4,
PostgreSQL 17 on the same machine. Measured December 2026.

**Setup:** the production build (`npm run build`), served by `node apps/api/dist/server.js`
with `NODE_ENV=production`, on the end-to-end database with the demo data
(`AI_PROVIDER=mock`, logging at `warn`, rate limits raised so they don't interfere). A client on
the same machine, so there is no network latency.

## API latency

`npm run bench:api` signs in as the demo owner and times each request: a warm-up, then
requests one after another (one user's view), then the busiest reads with 10 requests in
flight at once. Then it builds a 500-task project through the API, timing every write, and
times reading it back. Times include HTTP, JSON, auth and permission checks, and gzip.

| Request                                   |   n | p50 ms | p95 ms | p99 ms |
| ----------------------------------------- | --: | -----: | -----: | -----: |
| `POST /auth/login` (argon2id)             |  20 |   18.1 |   28.0 |   28.0 |
| `GET /auth/me`                            | 200 |    2.8 |    4.1 |    5.0 |
| `GET /orgs/:slug/projects`                | 200 |    4.1 |    6.9 |   11.8 |
| `GET …/projects/:id`                      | 200 |    3.5 |    5.1 |    6.6 |
| `GET …/tasks` (15 tasks)                  | 200 |    5.8 |    8.4 |   10.7 |
| `GET …/graph`                             | 200 |    5.6 |    8.8 |   10.8 |
| `GET …/risks` (engine runs on every read) | 200 |    5.3 |    6.5 |    7.3 |
| `GET …/activity?limit=20`                 | 200 |    5.1 |    7.3 |   10.2 |
| `GET …/tasks`, 10 in flight               | 500 |   19.5 |   25.3 |  104.9 |
| `GET …/risks`, 10 in flight               | 500 |   22.0 |   27.9 |   37.4 |
| `POST …/risks/explanation` (demo AI)      |  30 |   12.8 |   14.4 |   15.2 |
| `POST …/proposals/suggest` (demo AI)      |  30 |   13.2 |   16.4 |   16.5 |
| `POST …/tasks`                            | 500 |    5.9 |    7.8 |    9.3 |
| `POST …/dependencies` (with cycle check)  | 598 |    8.0 |   11.4 |   13.1 |
| `GET …/tasks` (500 tasks)                 |  50 |   17.7 |   20.3 |   24.7 |
| `GET …/risks` (500 tasks, 598 links)      |  50 |   15.2 |   17.5 |   20.6 |

What the numbers say:

- **Computing risks on every read is cheap** (ADR-0004). On the demo project, `/risks` costs
  about the same as listing tasks; at 500 tasks it is still faster than listing them, because the
  forecast itself takes a few milliseconds (engine numbers below) and the rest is the same
  database read.
- **Ten requests at once take about four times as long each**, because Node runs JavaScript on
  one thread and the database pool is small. Throughput still rises: 10 in flight at ~20 ms each
  is roughly 500 requests a second against ~170 one at a time. The rare p99/max outliers
  (100–200 ms) appear in every concurrent run; this benchmark doesn't show their cause.
- **Sign-in is the slowest normal request** on purpose: argon2id (19 MiB, 2 passes) makes
  guessing passwords from a stolen database expensive. At ~20 ms it costs a user nothing.
- **The demo AI's ~13 ms** is Orbit's own overhead around an AI call: the risk snapshot, Zod
  validation, the evidence check, writing the explanation and the `ai_requests` log row. A real
  model adds seconds on top (below).

### Compression

The benchmark found that Orbit sent everything uncompressed. Adding gzip (`compression`
middleware) cut the first page load by 62% (below) and costs the API about 1 ms a request at
p50. That was measured by alternating runs with and without `Accept-Encoding`
(`BENCH_IDENTITY=1`): e.g. `GET …/tasks` 5.4–5.5 ms gzipped vs 4.1 ms not. On a real network
the smaller responses more than repay that.

## Risk engine

`npm run bench -w @orbit/risk-engine` (Vitest bench, synthetic chain-plus-skip graphs; the
engine alone, no database):

| Tasks  | Mean    | p99    |
| ------ | ------- | ------ |
| 100    | 0.50 ms | 1.2 ms |
| 1,000  | 4.1 ms  | 8.3 ms |
| 10,000 | 61 ms   | 86 ms  |

Roughly linear in tasks plus links. Unit tests also assert 10,000 tasks finish in under 500 ms.
Earlier runs are in `docs/risk-engine.md`; this run was slower by up to 30% on the same machine,
which is the spread to expect from a laptop.

## Web bundle

From `npm run build -w @orbit/web` (Vite). Sizes are gzipped, which is what's sent:

| File                                     | Raw    | Gzipped | Loaded                     |
| ---------------------------------------- | ------ | ------- | -------------------------- |
| `vendor` (React, React Router, TanStack) | 444 kB | 138 kB  | every page                 |
| `index` (app shell, auth, landing)       | 70 kB  | 22 kB   | every page                 |
| CSS                                      | 63 kB  | 11 kB   | every page                 |
| `ProjectPage`                            | 39 kB  | 11 kB   | on opening a project       |
| `GraphView` (React Flow) + its CSS       | 210 kB | 67 kB   | only on the Graph tab      |
| `PlanReviewPage`                         | 22 kB  | 8 kB    | only when reviewing a plan |
| Other pages (planner, members, …)        | 13 kB  | 6 kB    | on their pages             |

Splitting by route keeps React Flow, the biggest single dependency, off every page but one.

## Page load

`npm run bench:pages`: Chromium (Playwright), a fresh browser context and the cache disabled on
every run, median of 5. "Throttled" is 150 ms latency and 1.6 Mbit/s down, roughly a slow 4G
phone. The signed-in project page is a fresh load of a project URL.

| Page         | Network   | Time to first byte | DOM ready | Largest paint |   Sent |
| ------------ | --------- | -----------------: | --------: | ------------: | -----: |
| Landing page | local     |               5 ms |    127 ms |        216 ms | 242 kB |
| Sign-in      | local     |               4 ms |    128 ms |        192 ms | 242 kB |
| Project      | local     |               3 ms |     58 ms |         92 ms | 260 kB |
| Landing page | throttled |             152 ms |    1.53 s |        1.90 s | 242 kB |
| Sign-in      | throttled |             152 ms |    1.53 s |        1.76 s | 242 kB |
| Project      | throttled |             151 ms |    1.47 s |        1.66 s | 260 kB |

**Before compression** the same pages sent 636 kB (693 kB for a project), and on the throttled
connection the landing page's DOM was ready at 3.48 s and its largest paint at 3.86 s. Gzip
halved the slow-phone load time.

## Real AI (Gemini free tier)

`npm run bench:ai`, against a local server with `AI_PROVIDER=gemini` and the developer's
free-tier key (never the deployed demo, which uses the demo AI), model
`gemini-3.5-flash-lite`. Calls 5 seconds apart through Orbit's own endpoints, so the time is
what a user waits for, including Orbit's checks and the retry when output fails validation.

| Request                     | Calls | Succeeded | Median | Slowest |
| --------------------------- | ----: | --------: | -----: | ------: |
| Explain the risks           |    10 |        10 | 10.6 s |  13.0 s |
| Suggest a fix (proposal)    |     5 |         5 |  4.9 s |   6.2 s |
| Plan a project from a brief |     3 |         3 |  7.9 s |  12.9 s |

Tokens per call (from `ai_requests`): an explanation ~4,300 in and ~700 out; a suggestion
~4,400 in and ~175 out; a plan ~460 in and ~950 out. The output length, not the input, sets the
time: suggestions write the least and are fastest. One of the three plans failed validation
once and was retried (2 attempts).

The run is small and on a free tier, so treat it as an order of magnitude. Earlier development
calls in `ai_requests` also show the failures a real provider brings: two `503`s on
explanations, one `400` and one 30-second timeout on plans. Orbit shows those as errors (and an
explanation falls back to the built-in summary), which is why the demo and every automated test
use the demo AI.

## End-to-end suite

The 14 Playwright journeys (`npm run test:e2e`, one worker) take 1.4 minutes locally, after a
build. On GitHub Actions the whole job, including installing Chromium, took 3.1 minutes on PR #11
(the lint, typecheck, unit/integration and build job: 1.6 minutes).

## Reproducing

```bash
npm run build
# Terminal 1: the production server on the e2e database, with the demo AI
NODE_ENV=production PORT=3200 AI_PROVIDER=mock LOG_LEVEL=warn \
  AUTH_RATE_LIMIT_MAX=100000 AI_RATE_LIMIT_PER_HOUR=100000 \
  DATABASE_URL=postgresql://orbit:orbit_local_dev@localhost:5432/orbit_e2e \
  node apps/api/dist/server.js
# Terminal 2
npm run bench:api          # resets nothing; reset with the seed's --reset between runs
npm run bench:pages
npm run bench -w @orbit/risk-engine
```

Raw results go to `benchmarks/results/*.local.json` (not committed).

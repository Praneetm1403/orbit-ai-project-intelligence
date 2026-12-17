# Orbit: AI Project Intelligence for Engineering Teams

> Your team's project workspace that doesn't just track work. It understands what changes mean.

Orbit is a project workspace for small software teams. It models tasks as a dependency graph,
detects delivery risks with a deterministic engine, uses AI to explain those risks and draft
plans, and requires human approval before any recommended change is applied.

**Live demo:** https://orbit-9bs1.onrender.com (sign in as `olivia@acme.test`, password
`orbit-demo-password`; other accounts in [`docs/deployment.md`](docs/deployment.md#live)). It
runs on free tiers, so the first visit after a quiet spell can take about a minute to wake up.

## Status

**M8: Production readiness, deployed.** What exists today:

- **Projects:** create, edit, and delete (OWNER only), with status, start and target dates, and
  progress (tasks done / total).
- **Tasks:** board (by status) and table views, plus an editor for status, priority, assignee,
  dates, estimate, milestone flag and blocked reason. Every save is **versioned**: if someone
  else changed the task first, you're told and can load their version instead of overwriting it.
- **Dependencies:** tasks can wait on other tasks. Orbit refuses any link that would create a
  loop (and tells you which loop), and draws the project as a left-to-right graph where you
  can link tasks by dragging.
- **Risks:** a deterministic engine forecasts when every task will finish, finds the critical
  path, and flags overdue, blocked and projected-late work, knock-on effects and missing
  estimates, each with its evidence and how certain it is. Missing estimates are reported as
  uncertainty, never filled with invented numbers.
- **Explanations and proposals:** Orbit explains the risk engine's findings in plain words
  (citing only findings the engine produced, with a built-in summary if the AI is unavailable),
  and suggests fixes as exact field changes. An owner approves a proposal and every change is
  applied in one transaction, exactly once; if anything changed since it was written, nothing
  is applied and it's marked out of date. The activity log shows the whole story.
- **AI planner:** describe a project in a few sentences and get a draft plan: tasks,
  estimates, milestones and what waits for what. Review and edit it with a live forecast,
  then accept it to create the project in one step. AI output is checked twice (shape, then
  meaning: no loops, no made-up tasks) and retried at most twice; nothing is saved until you
  accept. Works with Google Gemini, or a built-in demo planner when no key is set.
- **Activity log:** every change is written in the same database transaction as the change
  itself, recording who changed which field from what to what.
- **Accounts and workspaces (M2):** sign-in; workspaces with Owner / Member / Viewer roles;
  invite codes; strict tenant isolation. Removing a member unassigns their tasks.
- **Foundation (M1):** npm-workspaces monorepo, validated config, structured logs, a
  consistent error format, health checks, and CI.

**M8:** production-ready build: the API serves the web app from one origin,
with security headers and a Content Security Policy; a crash screen instead of a blank page;
expired sessions return you to sign-in and back. Deployment (Render + Neon, free tiers, demo AI)
is described in [`docs/deployment.md`](docs/deployment.md). Browser journeys (Playwright) and
accessibility scans (axe, WCAG 2.1 AA, both themes) run in CI, and measured numbers are in
[`docs/benchmarks.md`](docs/benchmarks.md). It's live on Render + Neon with seeded demo data.
Next is M9: the demo script and rehearsal. See [`docs/plan.md`](docs/plan.md).

## Prerequisites

- **Node.js 22.13 or newer** (`node --version`). Some lint tooling warns on older 22.x releases.
- **PostgreSQL 17**, installed locally or via Docker (see below).
- Git.

## Setup

```bash
git clone https://github.com/Praneetm1403/orbit-ai-project-intelligence.git
cd orbit-ai-project-intelligence
npm install
```

### 1. Database

**Option A: local PostgreSQL** (default). Run once as the PostgreSQL superuser:

```bash
psql -U postgres -h localhost -f scripts/setup-local-db.sql
```

This creates an `orbit` role (local-only password) and the `orbit_dev` and `orbit_test` databases.

**Option B: Docker.** `docker compose up -d` starts PostgreSQL on port **5433** with both
databases. Use port 5433 in the URLs in the next step.

### 2. Environment files

```bash
cp apps/api/.env.example apps/api/.env
cp apps/api/.env.example apps/api/.env.test
```

In `.env.test`, set `NODE_ENV=test`, `LOG_LEVEL=silent`, and change the database name in
`DATABASE_URL` to `orbit_test`. Both files are gitignored.

### 3. Migrate and run

```bash
npm run db:migrate   # apply migrations to orbit_dev
npm run db:seed      # optional: demo workspaces, projects and accounts
npm run dev          # API on :3000, web on http://localhost:5173
```

Open http://localhost:5173. The status card should show the API and database as operational.

### Demo data

`npm run db:seed` creates two demo workspaces (re-run with `npm run db:seed -- --reset` to
start fresh; it only ever touches the demo workspaces and accounts). Every account's password
is `orbit-demo-password` (set `SEED_PASSWORD` to change it):

| Account            | Role                                             |
| ------------------ | ------------------------------------------------ |
| `olivia@acme.test` | Owner of **Acme Learning (demo)**                |
| `max@acme.test`    | Member                                           |
| `vera@acme.test`   | Viewer (read-only)                               |
| `gus@globex.test`  | Owner of **Globex (demo)**, a separate workspace |

_Subscription platform launch_ is running late on purpose: Payments drives the critical path
past the target date, and there's a blocked task, an overdue task and a missing estimate for
the risk engine to find. _Customer onboarding revamp_ is on track, for contrast.

### AI

No key is needed: by default the API uses Orbit's **demo planner**, which builds a plan from
keywords in the brief (an app, a website, an event, an office move, or a general project) and
says so in the UI. To use Google Gemini's free tier instead, see
[docs/learning/m6.md](docs/learning/m6.md#gemini-setup-when-you-want-real-plans). Never turn on
billing for that Google project.

## Commands

| Command              | What it does                                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`        | API (watch mode) + web dev server                                                                                                 |
| `npm run check`      | Format check, lint, typecheck, unit tests                                                                                         |
| `npm test`           | Unit and component tests                                                                                                          |
| `npm run test:int`   | Migrate `orbit_test`, then run integration tests against it                                                                       |
| `npm run test:e2e`   | Build, then run the browser journeys and accessibility scans (creates `orbit_e2e`; first time: `npx playwright install chromium`) |
| `npm run build`      | Production build of web and API                                                                                                   |
| `npm run db:migrate` | Create/apply migrations in development                                                                                            |
| `npm run db:seed`    | Create the demo data (`-- --reset` to replace it)                                                                                 |
| `npm run db:studio`  | Browse the dev database in Prisma Studio                                                                                          |
| `npm run format`     | Format all files with Prettier                                                                                                    |

## Git workflow

`main` is protected: changes arrive through pull requests with passing CI. Branch names:
`feat/…`, `fix/…`, `docs/…`, `chore/…`. Commits follow
[Conventional Commits](https://www.conventionalcommits.org/).

## Troubleshooting

| Symptom                                                        | Fix                                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `Invalid configuration: DATABASE_URL ...` on start             | `apps/api/.env` missing or malformed; copy from `.env.example`            |
| `password authentication failed for user "orbit"`              | Run `scripts/setup-local-db.sql`, or check the password in `DATABASE_URL` |
| Readiness shows database unavailable                           | Is PostgreSQL running? On Windows: `Get-Service postgresql*`              |
| `prisma migrate dev` says permission denied to create database | The `orbit` role needs `CREATEDB` (the setup script grants it)            |
| Port 5432 already in use with Docker                           | Compose already uses 5433; check your `DATABASE_URL` port                 |

## Documentation

| Document                                     | Contents                                             |
| -------------------------------------------- | ---------------------------------------------------- |
| [docs/prd.md](docs/prd.md)                   | Product requirements, MVP scope, acceptance criteria |
| [docs/architecture.md](docs/architecture.md) | Components, request flow, failure paths              |
| [docs/database.md](docs/database.md)         | Schema, relationships, constraints, indexes          |
| [docs/api.md](docs/api.md)                   | Endpoints, error codes, permissions                  |
| [docs/design.md](docs/design.md)             | Visual design: theme, tokens, components             |
| [docs/security.md](docs/security.md)         | Auth, tenant isolation, known limitations            |
| [docs/testing.md](docs/testing.md)           | Test layers and commands                             |
| [docs/risk-engine.md](docs/risk-engine.md)   | Forecasting model, finding rules, benchmarks         |
| [docs/benchmarks.md](docs/benchmarks.md)     | Measured API, page-load, bundle and AI numbers       |
| [docs/demo.md](docs/demo.md)                 | 5-minute demo script for the live app                |
| [docs/plan.md](docs/plan.md)                 | Milestones and risk register                         |
| [docs/decisions/](docs/decisions/)           | Architectural decision records                       |
| [docs/learning/](docs/learning/)             | Study notes per milestone, with interview questions  |

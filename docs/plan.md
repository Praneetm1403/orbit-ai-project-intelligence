# Orbit — Milestone Plan and Risk Register

Status: **Draft for review** · Sized for **10–15 hours/week** (~12 h average)

Each milestone is a vertical slice: it ends with a working, tested feature merged to `main`
through a pull request, plus a short "what you should be able to explain" checklist.

## Milestones

| #   | Milestone                | Weeks | Est. hours | Deliverable                                                                                                                            |
| --- | ------------------------ | ----- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| M0  | Planning                 | 1     | 4–6        | These docs, reviewed and agreed                                                                                                        |
| M1  | Foundation               | 2     | 12–15      | Monorepo, strict TS, ESLint/Prettier, Vitest, Prisma + first migration, health endpoints, error format, logger, GitHub repo + CI       |
| M2  | Auth & workspaces        | 3–4   | 18–22      | Register/login/logout, sessions, orgs, invite codes, roles, membership middleware, **two-org isolation tests**, sign-in + workspace UI |
| M3  | Projects & tasks         | 5     | 14–18      | CRUD with versioned updates, activity events, project list, task board/table, task detail editor                                       |
| M4  | Dependency graph         | 6–7   | 16–20      | Edge API with cycle detection + row lock, graph endpoint, React Flow view. **You write the graph algorithms**; I review                |
| M5  | Risk engine              | 7–8   | 16–20      | Forward pass, findings with evidence/certainty, risk panel UI, click-through to tasks, benchmarks for engine                           |
| M6  | AI foundation + planner  | 9     | 14–18      | Provider interface, MockProvider, GeminiProvider, validation + retries, plan draft → review/edit → accept                              |
| M7  | Explanations & proposals | 10–11 | 18–22      | AI risk explanation with fallback, proposal suggestion, approve/reject with stale + exactly-once handling                              |
| M8  | Polish, deploy, evidence | 12    | 14–18      | Playwright e2e journeys, accessibility pass, Render + Neon deploy, benchmarks, all docs                                                |
| M9  | Demo                     | 13    | 6–8        | Rehearsed demo script, recorded video                                                                                                  |

**Total: ~130–165 hours ≈ 12–13 weeks.** Expect slippage on M2 and M7 (most new concepts);
the M9 week absorbs some of it.

### What "done" means for every milestone

1. Feature works in the UI against the real API and database.
2. Unit + integration tests written and **actually run** (output shown in the PR).
3. Lint and typecheck clean; CI green.
4. Docs updated to match what exists.
5. You can explain the milestone's checklist items without notes.

### Explain-it checklist (examples)

- **M2** Why hash session tokens? Why 404 instead of 403 across tenants? What stops a MEMBER calling the approve endpoint directly?
- **M3** What is optimistic concurrency and when does it fail? Why write activity in the same transaction?
- **M4** Why does BFS from the successor detect a cycle? What race does the row lock prevent? Complexity?
- **M5** Kahn's algorithm, forward pass, slack, and why unknown durations propagate as uncertainty.
- **M6** Why validate AI output twice (schema + semantics)? What happens on timeout?
- **M7** Walk through two simultaneous approvals line by line.

## Git workflow

- `main` is always deployable and **protected**: changes arrive only by pull request, CI must pass.
- Branches: `feat/m2-auth`, `fix/task-version-conflict`, `docs/...`, `chore/...`.
- Commits follow Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`).
- One PR per milestone slice (large milestones split into 2–3 PRs). PR description lists what
  changed, how it was tested (with real output), and known limitations.
- You review and merge PRs yourself. I never merge or force-push `main`.

## Local environment

- PostgreSQL 17 is installed and running as a Windows service → used for development and tests
  (separate `orbit_dev` and `orbit_test` databases).
- Docker is **not installed**. A `docker-compose.yml` for Postgres will be provided for other
  developers, and CI uses a Postgres service container, so Docker on your machine is optional.

## Risk register

| #   | Risk                                                         | Likelihood | Impact   | Mitigation                                                                                                                                                                         |
| --- | ------------------------------------------------------------ | ---------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Scope creep (P1 features, polish) delays core                | High       | High     | P0 only until M8; stretch goals listed separately                                                                                                                                  |
| R2  | Owner can't explain generated code in interviews             | Medium     | High     | Explain-it checklist per milestone; owner writes the graph engine                                                                                                                  |
| R3  | Gemini free tier rate limits / quota changes / output quirks | Medium     | Medium   | Provider interface + MockProvider; bounded retries; demo has deterministic fallback; checked at M6: quotas are small and vary by model, so the model is a setting (`GEMINI_MODEL`) |
| R4  | AI produces invalid or hallucinated references               | High       | Medium   | Zod + semantic validation; cite only IDs present in evidence; never persist without review                                                                                         |
| R5  | Cross-tenant data leak                                       | Low        | Critical | Scoped repos + composite FKs + two-org integration tests on every resource                                                                                                         |
| R6  | Concurrency bugs (double apply, cycle races, lost updates)   | Medium     | High     | Row locks, versions, conditional updates; dedicated concurrent tests                                                                                                               |
| R7  | Free-tier hosting cold starts / limits hurt the live demo    | Medium     | Medium   | Warm the service before demos; record video locally as backup                                                                                                                      |
| R8  | Windows-only quirks break CI on Linux                        | Medium     | Low      | `.gitattributes` LF normalization; CI from M1 catches it early                                                                                                                     |
| R9  | Prisma limitations (composite FKs, CHECK constraints)        | Medium     | Low      | Raw SQL in migrations where Prisma can't express a constraint                                                                                                                      |
| R10 | Availability drops below 10 h/week                           | Medium     | Medium   | Milestones are independently mergeable; the plan stretches without breaking                                                                                                        |

## Known limitations (accepted for MVP)

Calendar-day scheduling only, no realtime updates, no email, in-memory rate limiting (per
instance), invite code is a shared secret, no organization or account deletion.

From M3: lists are bounded rather than paginated (200 projects per workspace, 1,000 tasks per
project; the activity feed is cursor-paginated). The board changes status through the task
editor, not drag and drop. Other people's edits appear on refetch (window focus or your own
next change), not live; the version check makes this safe.

From M4: `npm audit` reports advisories in a dependency of the Prisma CLI (`effect`, via
`@prisma/config`). The CLI is a development tool and isn't part of the running app; fixing it
means changing the Prisma version, planned as a separate change.

## Needed from you, and when

| When | What                                                                                                                                               |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Now  | Review and approve these docs (or request changes)                                                                                                 |
| M1   | Confirm the empty GitHub repo exists; enable branch protection on `main` in GitHub settings (I'll give exact steps); optionally install GitHub CLI |
| M6   | Gemini API key added to your local `.env`                                                                                                          |
| M8   | Render and Neon accounts; approve the production deployment                                                                                        |

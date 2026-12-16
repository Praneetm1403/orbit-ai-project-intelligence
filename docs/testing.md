# Testing

Only tests that exist are listed here. Counts are updated when tests are added.

## Test layers

| Layer             | Tool                                 | Location                           | Needs DB?          | Command                     |
| ----------------- | ------------------------------------ | ---------------------------------- | ------------------ | --------------------------- |
| Unit (API)        | Vitest + Supertest                   | `apps/api/src/**/*.test.ts`        | No                 | `npm test -w @orbit/api`    |
| Unit (shared)     | Vitest                               | `packages/shared/src/**/*.test.ts` | No                 | `npm test -w @orbit/shared` |
| Component (web)   | Vitest + Testing Library + jsdom     | `apps/web/src/**/*.test.tsx`       | No                 | `npm test -w @orbit/web`    |
| Integration (API) | Vitest + Supertest + real PostgreSQL | `apps/api/src/**/*.int.test.ts`    | Yes (`orbit_test`) | `npm run test:int`          |
| End-to-end        | Playwright + axe-core                | `e2e/`                             | Yes (`orbit_e2e`)  | `npm run test:e2e`          |

`npm test` at the root runs every unit and component test. `npm run check` runs formatting,
lint, typecheck and unit tests: the same gates as CI, minus integration tests and the build.

## How integration tests work

1. `npm run test:int` loads `apps/api/.env.test` (CI sets the same variables directly).
2. It runs `prisma migrate deploy` against the test database, so tests always use the real
   migrated schema, never a hand-made one.
3. Test files run one at a time (`fileParallelism: false`) because they share one database.
4. Each test starts from empty tables (`TRUNCATE ... CASCADE` in `beforeEach`).
5. A guard refuses to run unless the database name contains `test`, so a misconfigured URL
   can't wipe development data.

## What M1 tests cover

- **Config** (`env.test.ts`): defaults, coercion, fail-fast on missing/invalid `DATABASE_URL`,
  and error messages that never echo secret values.
- **HTTP shell** (`app.test.ts`): liveness stays 200 when the DB is down; readiness 200/503;
  the standard error shape for unknown routes, malformed JSON and oversized bodies; request-id
  generation, reuse and sanitization; no `X-Powered-By` header.
- **Schema** (`db.int.test.ts`, 8 tests): DB-generated UUIDs, unique email, unique slug, one
  membership per user per org, the lower-case email and slug-format CHECK constraints, and
  cascade deletes of sessions/memberships.
- **Web** (`SystemStatus.test.tsx`): ready, 503 and network-failure states render correctly.

## What M2 tests cover

| File                                            | Tests | Highlights                                                                                                                                                                                                                          |
| ----------------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/permissions.test.ts`                    | 4     | The permission matrix matches the documented table                                                                                                                                                                                  |
| `shared/auth.test.ts`                           | 6     | Email normalization, password length bounds, slug rules                                                                                                                                                                             |
| `api/lib/crypto.test.ts`                        | 5     | argon2id format, salting, malformed-hash safety, token entropy                                                                                                                                                                      |
| `api/modules/auth/auth.int.test.ts`             | 12    | Only hashes stored; cookie flags; case-insensitive duplicate email; identical errors for wrong password and unknown email; rate limit → 429; form-encoded body → 415; logout invalidates a copied cookie; expired sessions rejected |
| `api/modules/orgs/orgs.int.test.ts`             | 12    | Create/join/regenerate invite; MEMBER and VIEWER refused by the API; last-owner rule; **two owners demoting each other concurrently leaves exactly one owner**                                                                      |
| `api/modules/orgs/tenant-isolation.int.test.ts` | 6     | Two tenants: every read/write on the other's workspace is 404 and changes nothing; a forbidden workspace is indistinguishable from a missing one                                                                                    |
| `web/features/auth/LoginPage.test.tsx`          | 3     | Client validation blocks the request; server error shown; signed-out users redirected                                                                                                                                               |

Totals after M2: 39 unit/component tests, 38 integration tests.

## What M3 tests cover

| File                                        | Tests | Highlights                                                                                                                                                                                                                                                                                    |
| ------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/tasks.test.ts`                      | 6     | Defaults, empty text → null, impossible dates, estimate bounds, `version` required on updates                                                                                                                                                                                                 |
| `api/modules/projects/projects.int.test.ts` | 9     | Task counts; date order checked on the merged record; stale version → 409 with the first change kept; role matrix; delete cascades tasks but keeps history; cross-tenant ids → 404; **the composite FK refuses a cross-tenant task row**; cursor pagination                                   |
| `api/modules/tasks/tasks.int.test.ts`       | 14    | completedAt / blockedReason / milestone rules; the activity log records exactly the changed fields; no-op saves skipped; **two simultaneous edits → exactly one 200 and one 409**; removing a member unassigns their tasks; **assigning during a removal never leaves a non-member assignee** |
| `web/features/projects/TaskEditor.test.tsx` | 3     | Sends the version it opened with; conflict → "Load latest version" → saves with the new version; the shared schema blocks invalid dates before any request                                                                                                                                    |

The activity-feed pagination test walks every page and checks the result equals the
database's own `(created_at DESC, id DESC)` order, with no gaps or repeats.

Totals after M3: 48 unit/component tests, 61 integration tests.

## What M4 tests cover

| File                                                | Tests | Highlights                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/graph.test.ts`                              | 20    | `findPath`: shortest path, unreachable, existing cycles, diamonds, 20,000-node chain under 500 ms. `topologicalSort`: valid order, deterministic tie-breaking, `stuck` nodes on cycles, unknown ids and duplicate edges, 5,000 nodes / ~15,000 edges under 500 ms. `layers`                                                 |
| `api/modules/dependencies/dependencies.int.test.ts` | 13    | Self-link, duplicate, direct and indirect cycles (message names the loop), diamonds allowed, cross-project refused by the API **and by the composite FKs directly**, roles and tenants, **two concurrent requests that together would form a cycle → exactly one succeeds**, graph order, deleting a task removes its links |

`graph.ts`'s `findPath` and `topologicalSort` are written by the project owner as a learning
exercise (`docs/learning/m4.md`); until they are, the 20 graph tests and the dependency
integration tests fail.

Totals after M4: 68 unit/component tests, 74 integration tests.

## What M5 tests cover

| File                                        | Tests | Highlights                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `risk-engine/schedule.test.ts`              | 17    | Forward pass: single task, chains, multiple prerequisites (latest wins; ties keep the first), planned starts, DONE predecessors, milestones (0 days), durations inferred from dates, unknown durations propagating downstream, in-progress tasks, diamonds, 10,000 tasks / ~30,000 links under 200 ms. Critical path from the last milestone, without milestones, and when nothing is known |
| `risk-engine/analyze.test.ts`               | 14    | The PRD launch story end to end; completed predecessor; overdue; blocked (marked and waiting); due soon; missing data naming the hidden milestone; one knock-on finding for many downstream tasks; sort order; determinism; cycles and unknown ids; the API contract (Zod); evidence caps; 10,000 tasks under 500 ms                                                                        |
| `api/modules/risks/risks.int.test.ts`       | 6     | Real database: forecast and findings, completedAt read from the database, project target date, empty project, "today" from the client (±1 day) and from the server, VIEWER access and tenant isolation                                                                                                                                                                                      |
| `web/features/projects/RisksPanel.test.tsx` | 3     | Forecast against target, findings, local "today" sent to the API, opening tasks from findings and the critical path, assumptions on request                                                                                                                                                                                                                                                 |

`npm run bench -w @orbit/risk-engine` benchmarks 100 / 1,000 / 10,000-task projects; results
are in `docs/risk-engine.md`.

`forwardPass` is written by the project owner as a learning exercise (`docs/learning/m5.md`);
until it is, most engine tests and the risk integration tests fail.

Totals after M5: 103 unit/component tests, 80 integration tests.

## What M6 tests cover

| File                                      | Tests | Highlights                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/planner.test.ts`                  | 11    | Semantic plan checks: duplicate keys, milestones with a duration, links to tasks that don't exist, self-links, duplicate links, loops (named by task title), every problem reported at once; brief and accept schemas                                                                                                                                                                                                                                    |
| `api/modules/ai/ai.test.ts`               | 14    | Retry loop (first answer valid; retries with feedback and summed tokens; gives up after 3; never retries a timeout or provider failure); shape-then-meaning parser; mock provider; JSON Schema matches the Zod schema and stays simple enough for Gemini; Gemini adapter: key in a header not the URL, JSON mode, safe error codes that never include the response body, timeout                                                                         |
| `api/modules/ai/demo-planner.test.ts`     | 7     | Demo planner: an app brief gets payments, iOS, Android, staff-screen and store tasks (and nothing it didn't mention); a website brief sizes copy by page count; office move and event plans; a general fallback that says so; always valid and deterministic, links only point forward; deadline noticed; project names from the first clause                                                                                                            |
| `api/modules/planner/planner.int.test.ts` | 12    | Real database: draft created with no project data; call logged without text; accept creates project, tasks and links in plan order and the engine forecasts it; two simultaneous accepts create one project; edited plan re-validated; invalid output retried then succeeds; 502 after 3 bad answers; 503 on timeout without retry; AI off; per-workspace hourly limit; drafts private to their author and workspace; discarded drafts can't be accepted |
| `web/features/planner/*.test.tsx`         | 7     | Live forecast and critical path while editing; "can't forecast" without an estimate; a loop named and accept disabled; accept sends the edited plan and dates; brief kept after a failure; demo and AI-off states                                                                                                                                                                                                                                        |

Every AI test uses the mock provider or a stubbed `fetch`; no test calls a real AI service.

`generateWithRetries` is written by the project owner as a learning exercise
(`docs/learning/m6.md`); until it is, the retry tests and most planner tests fail.

Totals after M6: **144 unit/component tests (31 engine, 49 shared, 44 API, 20 web), 92
integration tests.**

## What M7 tests cover

| File                                        | Tests | Highlights                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/proposals.test.ts`                  | 4     | Only allow-listed fields can change; unknown tasks and changing a target twice refused; explanations must cite real findings, once each, and cover every critical one                                                                                                                                                                                                                                                                                                                                                                             |
| `api/modules/insights/apply-plan.test.ts`   | 8     | `planApply`: writes when nothing moved; STALE for an edited task (named), a deleted task, an edited project; dates checked on the merged task; target before start; estimate on a milestone; first problem wins; clearing a date                                                                                                                                                                                                                                                                                                                  |
| `api/modules/insights/demo-advisor.test.ts` | 8     | Built-in summary of the forecast and critical path; cites only real findings and passes the same checks as an AI reply; next steps; honest when the finish is unknown; proposal moves the target and re-dates late tasks to their forecasts, never invents an estimate, null when nothing is late; evidence round-trips through the prompt                                                                                                                                                                                                        |
| `api/modules/insights/insights.int.test.ts` | 13    | Real database: explanation stored with its findings; stale after an edit; fallback when the AI fails or is off; a reply citing a made-up finding is retried; viewers read only; suggest → approve changes the plan and the risks clear, events carry the proposal id; **two owners approving at once apply it once**; **a task edited in between makes it STALE, 409, nothing applied**; only owners decide; AI held to the rules (no invented estimate, no unknown task); nothing to correct; hand-written proposals validated; tenant isolation |
| `web/features/insights/insights.test.tsx`   | 5     | Changes shown as now → proposed; approve asks first; "changed since" warning and the stale error; members can't decide; explanation labelled with its writer, stale notice, points tied to findings; viewers see no actions                                                                                                                                                                                                                                                                                                                       |

`planApply` is written by the project owner as a learning exercise (`docs/learning/m7.md`);
until it is, its tests and the proposal integration tests fail.

Totals after M7: **169 unit/component tests (31 engine, 53 shared, 60 API, 25 web), 105
integration tests.**

## What M8 tests cover (production hardening)

| File                                    | Tests | Highlights                                                                                                                                                                                                                                 |
| --------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `api/middleware/web.test.ts`            | 8     | Deep links get `index.html` (never cached); hashed assets cached for a year; a missing asset is a 404, not HTML; `/api` untouched; refuses to start without a build; strict CSP (no unsafe scripts), anti-framing; HSTS only in production |
| `web/components/ErrorBoundary.test.tsx` | 4     | A crash shows a way out (no internals); "Orbit has been updated" for stale code after a release; resets on navigation                                                                                                                      |
| `web/lib/queryClient.test.ts`           | 6     | Any 401 UNAUTHENTICATED (query or change) signs out locally, a wrong password doesn't; 4xx not retried; the return path after sign-in can't leave Orbit                                                                                    |
| `api/modules/tasks/tasks.int.test.ts`   | +1    | **A removal never deadlocks with an assignment in flight:** forces the lock order that once deadlocked in CI; the existing race test now also checks both status codes                                                                     |
| `web/features/auth/LoginPage.test.tsx`  | +0    | Redirect now remembers the page ("Sign in to pick up where you left off.")                                                                                                                                                                 |

Also checked by hand on a local production build (`docs/deployment.md`): every screen under
the CSP with no violations, the graph view's lazy-loaded code, session expiry → sign-in → back
to the same tab.

Totals after M8 (benchmarks and keyboard pass): **192 unit/component tests (31 engine, 53
shared, 69 API, 39 web), 106 integration tests.** Plus 14 end-to-end journeys, including the
accessibility scans and the keyboard journey.

### M9: demo accounts on the sign-in page

| File                                   | Added | What it proves                                                                                                           |
| -------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------ |
| `api/config/env.test.ts`               | +1    | `SHOW_DEMO_ACCOUNTS` is off unless set to `true`; any other value stops startup                                          |
| `api/modules/auth/auth.int.test.ts`    | +3    | `GET /api/auth/demo` returns nothing when off or before seeding; lists only existing demo accounts, in order, signed out |
| `web/features/auth/LoginPage.test.tsx` | +2    | One click signs in with that account; no panel when the server offers none                                               |
| `e2e/accounts.spec.ts`                 | +1    | A visitor signs in to the demo with one click and lands on the workspace                                                 |

Totals after M9: **195 unit/component tests (31 engine, 53 shared, 70 API, 41 web), 109
integration tests, 15 end-to-end journeys.**

## End-to-end tests (M8)

A real browser (Chromium) against the **production build**: the same server, security headers
and CSP that Render runs, on its own database `orbit_e2e` (created and migrated by
`e2e/global-setup.ts`, then filled with the demo data), with Orbit's demo AI. Tests run one at
a time, because several reset the demo data. CI runs them in a separate job and keeps the
report and traces when something fails.

| Journey (`e2e/`)         | What a user does                                                                                                                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounts.spec.ts`       | Sign up → create a workspace → empty project list; a deep link while signed out → sign in → back to that page; sign out ends the session; a wrong password is refused                                                        |
| `planner.spec.ts`        | Plan with AI from an example brief → review with the forecast → accept → a real project with its tasks and history                                                                                                           |
| `proposals.spec.ts`      | Explain the risks (Demo AI) → suggest a fix → approve after confirming → applied, with "(from an approved proposal)" in the activity                                                                                         |
| `roles.spec.ts`          | A viewer changes nothing; a member suggests but can't approve, an owner can; another workspace's URL shows "Workspace not found"                                                                                             |
| `stale-proposal.spec.ts` | Written by the project owner (`docs/learning/m8.md`): Max edits a task in his own session, Olivia's approval of the proposal is refused as out of date, and the activity shows Max's edit but nothing from the proposal      |
| `keyboard.spec.ts`       | Keyboard only: the skip link, the project views with the arrow keys, a task opened with Enter from the board and from the graph, and focus back on the same card or task after Escape                                        |
| `accessibility.spec.ts`  | axe-core, WCAG 2.1 A + AA, on every main screen (public pages, project list, all six project tabs, the editor dialog, members, planner, plan review) in **both** themes, with reduced motion so text isn't measured mid-fade |

Every locator is a role and an accessible name (`getByRole('button', { name: 'Approve and
apply' })`), the way assistive technology finds things, so the journeys also check labels.

**What the first accessibility run found and fixed:** the light theme's success, warning and
danger colours were below 4.5:1 contrast on their tinted badges (now darker); the project
header's `<dl>` wrapped its first label in an extra element, so screen readers couldn't pair it
with its value; one dimmed "nothing" label was too faint.

### Keyboard

Automated checks find only part of the problems, so every journey was also done by hand with
the keyboard alone (Chromium, production build): Tab order, a visible focus ring on every
stop, focus kept inside dialogs, Escape to close. It found five problems, now fixed, and
`keyboard.spec.ts` plus `components/keyboard.test.tsx` keep them fixed:

| Found                                                                                                                             | Fix                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Closing a dialog (Escape, Close, Save) dropped focus on the page body, so a keyboard user started again from the top (WCAG 2.4.3) | `Modal` gives focus back to the element that opened it, including when the dialog is unmounted rather than closed              |
| The project views were six Tab stops                                                                                              | WAI-ARIA tabs: one stop, the arrow keys and Home/End switch views, and the content is a `tabpanel` labelled by its tab         |
| In the graph, arrows were announced as "Edge from 8f90eb7a… to 38eb9569…" and showed no focus                                     | Each task and arrow has a name ("Release testing waits on Payments integration") and an accent focus style                     |
| In the graph, Enter on a focused task did nothing (React Flow opens tasks on click only)                                          | Enter opens it. A first version also let that Enter submit the editor it opened, which saved the task: the key is now consumed |
| No way past the header, and the workspace pages had no `<main>` landmark                                                          | A "Skip to content" link as the first Tab stop, and `<main id="main">`                                                         |

Not done: a screen-reader pass (NVDA or VoiceOver). The structure is there (labels, roles,
landmarks), but no one has listened to it.

## Mocking policy

- Unit tests replace external dependencies with small fakes (e.g. a fake DB with only `$queryRaw`).
- Integration tests use a real PostgreSQL. Never a mocked ORM.
- AI calls (from M6) always use `MockProvider` in automated tests. Real-provider tests will be
  opt-in and skipped when no API key is configured.

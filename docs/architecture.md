# Orbit — Architecture

Status: **Draft for review** · Describes the _planned_ design. Sections are marked as
implemented once code exists.

## 1. Shape of the system

A **modular monolith**: one Node.js process serves the REST API and the built React app,
backed by one PostgreSQL database. See [ADR-0001](decisions/0001-modular-monolith.md).

```mermaid
flowchart LR
  B[Browser<br/>React + TanStack Query] -- HTTPS, session cookie --> API

  subgraph API[Express app · one process]
    direction TB
    MW[Middleware<br/>request id · logging · auth · rate limit · validation]
    MOD[Modules<br/>auth · orgs · projects · tasks · dependencies<br/>risk · planner · proposals · activity]
    ENG[Risk engine<br/>pure functions, no I/O]
    AIS[AI service<br/>provider interface]
    MW --> MOD
    MOD --> ENG
    MOD --> AIS
  end

  MOD -- Prisma, transactions --> PG[(PostgreSQL<br/>source of truth)]
  AIS -- HTTPS, timeout + retries --> LLM[Gemini<br/>or Mock / Claude / OpenAI]
```

Why one process: one developer, one deployable, no network hops between modules, and
transactions that span modules (e.g. _accept plan_ writes projects, tasks, dependencies and
activity together). Module boundaries are enforced by folder structure and imports, not by
the network.

## 2. Repository layout

npm workspaces (no extra tooling to install):

```
orbit/
├─ apps/
│  ├─ api/                 Express + Prisma
│  │  ├─ prisma/           schema.prisma, migrations, seed.ts
│  │  └─ src/
│  │     ├─ app.ts         builds the Express app (used by server and tests)
│  │     ├─ server.ts      starts listening
│  │     ├─ config/        env parsing with Zod — fails fast on bad config
│  │     ├─ lib/           logger, errors, db client, http helpers
│  │     ├─ middleware/    requestId, auth, requireRole, rateLimit, errorHandler
│  │     └─ modules/
│  │        └─ tasks/      tasks.routes.ts · tasks.service.ts · tasks.repo.ts · tasks.test.ts
│  └─ web/                 React + Vite
│     └─ src/ (routes/, features/, components/ui/, lib/api.ts)
├─ packages/
│  ├─ shared/              Zod schemas + types shared by api and web (single source of truth)
│  └─ risk-engine/         forward pass, critical path, findings; zero dependencies on Express/Prisma (graph algorithms live in shared/graph.ts)
├─ e2e/                    Playwright tests
├─ benchmarks/
└─ docs/
```

`risk-engine` is a separate package on purpose: it takes plain data in and returns plain data
out, so it is trivially unit-testable and benchmarkable, and it cannot accidentally touch the
database.

## 3. Layering inside a module

| Layer                      | Responsibility                                                         | Must not                      |
| -------------------------- | ---------------------------------------------------------------------- | ----------------------------- |
| `*.routes.ts` (controller) | Parse/validate request with Zod, call service, shape HTTP response     | Contain business rules or SQL |
| `*.service.ts`             | Business rules, authorization decisions, transactions, activity events | Know about `req`/`res`        |
| `*.repo.ts`                | Prisma queries, always scoped by `organizationId`                      | Make business decisions       |

Repos take a transaction client (`tx`) parameter so a service can compose several repos in
one transaction.

## 4. Request flow (example: update a task)

```
PATCH /api/orgs/acme/tasks/:taskId   { version: 4, dueDate: "2026-12-10" }
  1. requestId      attach X-Request-Id, child logger
  2. authenticate   cookie → sha256(token) → Session row → user   (401 if missing/expired)
  3. loadMembership org slug + user → Membership                 (404 if not a member)
  4. requireRole    MEMBER or OWNER                               (403 for VIEWER)
  5. validate       Zod body schema from packages/shared          (400 VALIDATION_ERROR)
  6. service        in one transaction:
                      find task WHERE id AND organizationId       (404 TASK_NOT_FOUND)
                      validate dates, assignee membership         (422)
                      UPDATE ... WHERE id AND version = 4         (0 rows → 409 CONFLICT)
                      INSERT activity_event
  7. respond        200 with updated task (version 5)
  8. errorHandler   maps AppError → { error: { code, message, requestId } }; unknown → 500
```

The org is always taken from the URL and **verified against the session's membership** — the
client never supplies a trusted `organizationId`, `userId` or role.

## 5. Module responsibilities

| Module       | Owns                                    | Key rules                                                           |
| ------------ | --------------------------------------- | ------------------------------------------------------------------- |
| auth         | users, sessions                         | argon2id hashing; opaque session tokens stored hashed; rate-limited |
| orgs         | organizations, memberships, invite code | last OWNER cannot leave or be demoted                               |
| projects     | projects                                | archived projects are read-only                                     |
| tasks        | tasks                                   | optimistic concurrency via `version`; assignee must be a member     |
| dependencies | task_dependencies                       | DAG invariant; serialized per project (see §7)                      |
| risk         | analysis snapshots, findings            | calls `risk-engine`; never calls AI itself                          |
| planner      | plan drafts                             | AI output validated; accept is one transaction                      |
| proposals    | change proposals                        | OWNER approval; stale detection; exactly-once apply                 |
| activity     | activity events                         | append-only; written inside callers' transactions                   |
| ai           | provider adapters, request log          | timeouts, bounded retries, schema validation                        |

## 6. Authorization model

| Action                                                  | OWNER | MEMBER | VIEWER |
| ------------------------------------------------------- | :---: | :----: | :----: |
| Read workspace, projects, tasks, graph, risks, activity |   ✓   |   ✓    |   ✓    |
| Create / edit projects, tasks, dependencies             |   ✓   |   ✓    |   —    |
| Delete project                                          |   ✓   |   —    |   —    |
| Generate / accept AI plan                               |   ✓   |   ✓    |   —    |
| Request AI risk explanation                             |   ✓   |   ✓    |   —    |
| Create change proposal                                  |   ✓   |   ✓    |   —    |
| **Approve / reject proposal**                           |   ✓   |   —    |   —    |
| Manage members, roles, invite code                      |   ✓   |   —    |   —    |

Non-members get `404` (not `403`) for org resources, so the API does not reveal whether
another organization's resource exists.

## 7. Dependency graph and risk engine

**Representation.** For one project, load all tasks and all edges with two indexed queries
(`WHERE project_id = ?`), build adjacency lists in memory. Projects are small (hundreds to low
thousands of tasks), so this avoids per-node database round-trips.

**Cycle check on insert of edge `A → B`.** A cycle appears iff `A` is already reachable from
`B`. Run BFS from `B` over successor edges; if it reaches `A`, reject and return the path.
Cost: O(V + E) worst case.

**Race condition.** Two concurrent requests could each add an edge that is safe alone but
forms a cycle together. The service therefore takes `SELECT ... FROM projects WHERE id = ? FOR NO KEY UPDATE`
inside the transaction before checking, which serializes dependency writes _per project_.
(`NO KEY UPDATE` rather than `UPDATE`: it doesn't block foreign-key checks from rows that
reference the project, which could otherwise deadlock; see docs/learning/m2.md.)

**Scheduling model** (documented assumptions, ADR-0005):

- Calendar days; no weekends/holidays; finish-to-start with zero lag.
- Duration = `estimatedDays`; if absent but both `startDate` and `dueDate` exist, duration is
  inferred from them and marked _inferred_; otherwise duration is **unknown**.
- Forward pass in topological order (Kahn's algorithm, O(V + E)):
  `projectedStart = max(today, plannedStart, max(projectedFinish of predecessors))`,
  `projectedFinish = projectedStart + duration`. DONE tasks use their completion date.
- Unknown durations propagate _uncertainty_ downstream instead of numbers.
- Slack = `dueDate − projectedFinish`. Critical chain = predecessors with zero or negative
  slack traced back from the latest-finishing milestone.

**Finding types and certainty.**

| Type                  | Meaning                                                     | Certainty             |
| --------------------- | ----------------------------------------------------------- | --------------------- |
| OVERDUE               | due date passed, not DONE                                   | CONFIRMED             |
| BLOCKED               | has unfinished predecessors (can't start) or status BLOCKED | CONFIRMED             |
| DUE_SOON              | due within 3 days, not DONE                                 | CONFIRMED             |
| PROJECTED_LATE        | projected finish after due date, full data on the path      | PROJECTED             |
| DOWNSTREAM_IMPACT     | an upstream task is late/blocked; this task may slip        | PROJECTED or POSSIBLE |
| MISSING_SCHEDULE_DATA | no duration/dates, forecast unknown past this point         | —                     |

Every finding carries `evidence` (task IDs, edge path, dates used) and `assumptions`.

**When risks are computed.** On read — the engine runs in milliseconds for realistic projects,
so findings are always fresh. A **snapshot** is persisted when an AI explanation or a proposal
is generated, so those always point at the exact facts they were based on, and so "what changed
since last review" can diff snapshots. See [ADR-0004](decisions/0004-risk-on-read-with-snapshots.md).

## 8. AI integration

```ts
interface LlmProvider {
  name: string;
  generateJson(req: {
    system: string;
    user: string;
    schemaName: string;
    jsonSchema: object;
    timeoutMs: number;
  }): Promise<{ text: string; usage?: Usage }>;
}
```

Adapters: `MockProvider` (deterministic fixtures, used by all automated tests, and a demo planner
when no key is set), `GeminiProvider` (REST `generateContent` through `fetch`, no SDK, with JSON
mode and our JSON Schema), Claude/OpenAI later. Chosen by `AI_PROVIDER` (`mock` | `gemini` |
`off`; default `mock`, or `off` in production). Only `modules/ai` talks to a provider. _Built in M6._

Pipeline for every AI call:

1. Build prompt from **structured evidence** produced by the app (never raw DB access).
2. Call provider with timeout (default 30 s).
3. `JSON.parse` + Zod validate. Then **semantic validation** (e.g. plan dependencies refer to
   plan-local task keys and form a DAG; explanations only cite task IDs present in the evidence).
4. On invalid output: retry up to 2 more times, telling the model what was wrong, then fail with
   `AI_INVALID_OUTPUT`. A timeout or provider error is **not** retried (`AI_UNAVAILABLE`):
   waiting another 30 s for the same failure, or spending quota, helps nobody. Before calling,
   a per-workspace hourly limit is checked by counting `ai_requests` rows.
5. Log an `ai_requests` row: provider, model, status, attempts, latency, token counts — **no prompt or response text**.

The LLM never receives credentials, never produces SQL, and never mutates data. Its output becomes
a _draft_ or _proposal_ that the normal services validate and a human accepts.

AI calls are synchronous with a timeout (no queue). See [ADR-0002](decisions/0002-no-queue-initially.md).

## 9. Proposal lifecycle

```
PENDING ──approve (OWNER)──▶ APPLIED
   │  └─reject──▶ REJECTED
   └─approve but data changed──▶ STALE
```

Approve = validate + apply in **one transaction**:

1. `SELECT ... FROM change_proposals WHERE id=? FOR UPDATE` — a concurrent approval blocks
   here until the first commits; if status is no longer `PENDING`, return the current state
   without applying anything (exactly-once).
2. Lock referenced tasks `FOR NO KEY UPDATE`, in id order; compare each `expectedVersion`; mismatch → status `STALE`, 409.
3. Re-run validation (dates, assignee membership, permissions of the approver).
4. Apply changes, bump versions, write activity events, set `APPLIED`, `approvedById`, `appliedAt`.
5. Any error → transaction rolls back; proposal stays `PENDING`.

_As built (M7):_ step 2 also locks the project row; the decision itself ("still valid?") is a
pure function, `planApply` (`modules/insights/apply-plan.ts`), so every rule is unit-tested. A
stale proposal is marked `STALE` (with the reason and a `proposal.stale` event) in a transaction
that commits, then the API answers `409 PROPOSAL_STALE`. Task changes go through the same
`updateTaskInTx` as the task editor, so a proposal can't bypass a task rule, and each event
records the `proposalId`.

**Explanations** never fail because of the AI: if the provider fails, Orbit's built-in summary
(`modules/insights/demo-advisor.ts`, the same code the demo provider uses) explains the same
findings, and the UI says so.

## 10. Failure paths

| Failure                        | Behavior                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Database unavailable           | `/api/health/ready` returns 503; requests return 503 `DATABASE_UNAVAILABLE`; no partial writes (transactions) |
| AI timeout / provider down     | `503 AI_UNAVAILABLE`; risk panel shows deterministic findings + notice; planner shows retry option            |
| AI returns invalid JSON        | bounded retries → `502 AI_INVALID_OUTPUT`; nothing persisted                                                  |
| Two users edit same task       | second gets `409 CONFLICT` with current version; UI offers reload                                             |
| Concurrent cycle-forming edges | per-project row lock serializes; second gets `422 DEPENDENCY_CYCLE`                                           |
| Proposal approved twice        | conditional status update → applied once; second call returns current state                                   |
| Proposal based on old data     | `409 PROPOSAL_STALE`; user regenerates                                                                        |
| Server crash mid-request       | transaction rolled back by Postgres                                                                           |

## 11. Observability

- `pino` JSON logs; every line has `requestId`; sensitive fields redacted by config.
- `GET /api/health/live` (process up), `GET /api/health/ready` (DB reachable, 2 s timeout). _Implemented in M1._
- `ai_requests` table gives AI latency/failure rates for benchmarks.

## 12. Deployment

One Render web service (Node) serves `/api/*` and the static React build — same origin, so no
CORS and first-party cookies. Neon managed Postgres. Migrations run via `prisma migrate deploy`
before start. CI on GitHub Actions with a Postgres service container.

_As built (M8):_ `render.yaml` describes the service; `middleware/web.ts` serves the build
(hashed assets cached for a year, `index.html` never cached, deep links get `index.html`, `/api`
untouched); `middleware/headers.ts` adds helmet with a strict CSP. Responses are gzipped (`compression`): measured in `docs/benchmarks.md`, it cut the first page load from 636 kB to 242 kB. Free instances have no
pre-deploy step, so `npm run start:prod` runs the migrations and then the server. Details and
free-tier limits: [`deployment.md`](deployment.md).

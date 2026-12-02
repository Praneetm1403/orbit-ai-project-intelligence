# API

Base path `/api`. JSON in and out. Authenticated with the `orbit_session` cookie set by
register/login. Request and response shapes are the Zod schemas in `packages/shared`.
(A generated OpenAPI document is planned once more endpoints exist; see `docs/plan.md`.)

## Errors

Every error has one shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "requestId": "3f1c…",
    "details": [{ "path": "email", "message": "Enter a valid email address" }]
  }
}
```

| Status | Codes                                                                                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400    | `VALIDATION_ERROR`, `INVALID_JSON`                                                                                                                     |
| 401    | `UNAUTHENTICATED`, `INVALID_CREDENTIALS`                                                                                                               |
| 403    | `FORBIDDEN` (member of the workspace, but the role lacks permission)                                                                                   |
| 404    | `NOT_FOUND` (also for workspaces you aren't a member of), `ROUTE_NOT_FOUND`, `INVALID_INVITE_CODE`                                                     |
| 409    | `EMAIL_TAKEN`, `SLUG_TAKEN`, `ALREADY_MEMBER`, `LAST_OWNER`, `VERSION_CONFLICT`, `DEPENDENCY_EXISTS`, `DEPENDENCY_CYCLE`, `PROPOSAL_STALE`, `CONFLICT` |
| 413    | `PAYLOAD_TOO_LARGE` (bodies over 100 kB)                                                                                                               |
| 415    | `UNSUPPORTED_MEDIA_TYPE` (mutating bodies must be JSON)                                                                                                |
| 429    | `RATE_LIMITED` (sign-in attempts per IP; AI calls per workspace per hour)                                                                              |
| 502    | `AI_INVALID_OUTPUT` (the AI answered 3 times, never validly; nothing saved)                                                                            |
| 503    | `AI_UNAVAILABLE` (AI off, provider down or out of quota, or a timeout; nothing saved)                                                                  |
| 503    | `DATABASE_UNAVAILABLE`                                                                                                                                 |
| 500    | `INTERNAL_ERROR`                                                                                                                                       |

## Health

| Method | Path            | Auth | Response                                              |
| ------ | --------------- | ---- | ----------------------------------------------------- |
| GET    | `/health/live`  | –    | `200 { "status": "ok" }`                              |
| GET    | `/health/ready` | –    | `200` or `503 { "status", "checks": { "database" } }` |

## Auth

| Method | Path             | Auth             | Body                        | Success                                                |
| ------ | ---------------- | ---------------- | --------------------------- | ------------------------------------------------------ |
| POST   | `/auth/register` | – (rate limited) | `{ name, email, password }` | `201 { user }` + session cookie                        |
| POST   | `/auth/login`    | – (rate limited) | `{ email, password }`       | `200 { user }` + session cookie                        |
| POST   | `/auth/logout`   | session          | –                           | `204`, cookie cleared, session deleted                 |
| GET    | `/auth/me`       | session          | –                           | `200 { user, workspaces: [{ id, name, slug, role }] }` |

## Workspaces

`:orgSlug` routes require membership (non-members get 404). The **Permission** column refers
to `packages/shared/src/permissions.ts`.

| Method | Path                             | Permission                            | Body             | Success                                                                                                  |
| ------ | -------------------------------- | ------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------- |
| POST   | `/orgs`                          | signed in                             | `{ name, slug }` | `201 { workspace }`; caller becomes OWNER                                                                |
| POST   | `/orgs/join`                     | signed in (rate limited)              | `{ inviteCode }` | `200 { workspace }` as MEMBER                                                                            |
| GET    | `/orgs/:orgSlug`                 | `workspace.read`                      | –                | `200 { workspace: { id, name, slug, role, inviteCode? } }`, where `inviteCode` is returned only to OWNER |
| POST   | `/orgs/:orgSlug/invite-code`     | `invite.regenerate`                   | –                | `200 { inviteCode }`; the old code stops working                                                         |
| GET    | `/orgs/:orgSlug/members`         | `workspace.read`                      | –                | `200 { members: [{ userId, name, email, role, joinedAt }] }`                                             |
| PATCH  | `/orgs/:orgSlug/members/:userId` | `members.manage`                      | `{ role }`       | `200 { member }`; `409 LAST_OWNER` if it would leave no owner                                            |
| DELETE | `/orgs/:orgSlug/members/:userId` | `members.manage`, or yourself (leave) | –                | `204`; `409 LAST_OWNER` for the only owner                                                               |

Removing a member also unassigns their tasks (each recorded as `task.unassigned`).

### Example: change a member's role

```bash
curl -i -X PATCH http://localhost:3000/api/orgs/acme/members/<userId> \
  -H 'Content-Type: application/json' -b 'orbit_session=<token>' \
  -d '{"role":"VIEWER"}'
```

## Projects, tasks and activity (M3)

All paths below are under `/orgs/:orgSlug/projects`. A project or task id from another
workspace returns 404, exactly like a made-up id. Dates are calendar dates, `YYYY-MM-DD`.

| Method | Path                        | Permission       | Body / query                                                    | Success                        |
| ------ | --------------------------- | ---------------- | --------------------------------------------------------------- | ------------------------------ |
| GET    | `/`                         | `workspace.read` | –                                                               | `200 { projects }` with counts |
| POST   | `/`                         | `project.write`  | `{ name, description?, status?, startDate?, targetDate? }`      | `201 { project }`              |
| GET    | `/:projectId`               | `workspace.read` | –                                                               | `200 { project }`              |
| PATCH  | `/:projectId`               | `project.write`  | `{ version, ...fields }`                                        | `200 { project }`              |
| DELETE | `/:projectId`               | `project.delete` | –                                                               | `204`; its tasks are deleted   |
| GET    | `/:projectId/tasks`         | `workspace.read` | –                                                               | `200 { tasks }`                |
| POST   | `/:projectId/tasks`         | `project.write`  | `{ title, ...optional fields }` (see `createTaskRequestSchema`) | `201 { task }`                 |
| GET    | `/:projectId/tasks/:taskId` | `workspace.read` | –                                                               | `200 { task }`                 |
| PATCH  | `/:projectId/tasks/:taskId` | `project.write`  | `{ version, ...fields }`                                        | `200 { task }`                 |
| DELETE | `/:projectId/tasks/:taskId` | `project.write`  | –                                                               | `204`                          |
| GET    | `/:projectId/activity`      | `workspace.read` | `?limit=1..100` (default 30), `?cursor=`                        | `200 { events, nextCursor }`   |

Optional task fields: `description`, `status`, `priority`, `isMilestone`, `assigneeId`,
`startDate`, `dueDate`, `estimatedDays`, `blockedReason`.

### Updates and versions

Every PATCH must include `version`, the version the client last read. If the record has
changed since, the API returns `409 VERSION_CONFLICT` and changes nothing; reload, re-apply,
and send the new version. A PATCH that changes nothing returns the record without bumping the
version or writing an event. In a PATCH, omitting a field leaves it as is, and `null` clears it.

Rules the server applies to the merged record:

- Due date ≥ start date (target ≥ start for projects), else `400` naming the field.
- `assigneeId` must be a member of the workspace, else `400` on `assigneeId`.
- Milestones always have `estimatedDays = 0`; a positive estimate is a `400`.
- `completedAt` is set when status becomes `DONE` and cleared when it leaves `DONE`.
- `blockedReason` is kept only while status is `BLOCKED`.

### Activity events

`eventType` is one of `project.created`, `project.updated`, `project.deleted`, `task.created`,
`task.updated`, `task.deleted`, `task.unassigned`. For updates, `metadata.changes` maps each
changed field to `[before, after]`. Events come newest first; pass `nextCursor` back as
`?cursor=` for the next, older page (`null` means there are no more).

```bash
curl -i -X PATCH http://localhost:3000/api/orgs/acme/projects/<projectId>/tasks/<taskId> \
  -H 'Content-Type: application/json' -b 'orbit_session=<token>' \
  -d '{"version":3,"status":"DONE"}'
```

## Dependencies and graph (M4)

Also under `/orgs/:orgSlug/projects/:projectId`. A dependency means "predecessor must finish
before successor starts".

| Method | Path                          | Permission       | Body                             | Success                              |
| ------ | ----------------------------- | ---------------- | -------------------------------- | ------------------------------------ |
| GET    | `/graph`                      | `workspace.read` | –                                | `200 { tasks, dependencies, order }` |
| GET    | `/dependencies`               | `workspace.read` | –                                | `200 { dependencies }`               |
| POST   | `/dependencies`               | `project.write`  | `{ predecessorId, successorId }` | `201 { dependency }`                 |
| DELETE | `/dependencies/:dependencyId` | `project.write`  | –                                | `204`                                |

`order` lists task ids so that each task comes after everything it waits on.

Errors when linking:

- `400 VALIDATION_ERROR`: a task can't depend on itself.
- `404 NOT_FOUND`: either task isn't in this project.
- `409 DEPENDENCY_EXISTS`: the link already exists.
- `409 DEPENDENCY_CYCLE`: the link would create a loop. The message names it, e.g.
  `That would create a loop: “Launch” → “Auth API” → “Payments” → “Launch”.`

Deleting a task removes its links (`task.deleted` metadata includes `dependenciesRemoved`).
Linking and unlinking write `dependency.created` / `dependency.deleted` events.

## Risks (M5)

Also under `/orgs/:orgSlug/projects/:projectId`.

| Method | Path     | Permission       | Query              | Success                               |
| ------ | -------- | ---------------- | ------------------ | ------------------------------------- |
| GET    | `/risks` | `workspace.read` | `today` (optional) | `200 { summary, findings, schedule }` |

Computed on every request by the pure risk engine (nothing is stored). `today` is the caller's
local date (`YYYY-MM-DD`); it must be within one day of the server's UTC date, else
`400 VALIDATION_ERROR`. Without it, the server's UTC date is used.

- `summary`: engine version, `asOf`, counts by severity, `projectedFinish`, `targetDate`,
  `targetSlackDays`, `criticalPath` (task ids), `unknownForecasts`, model `assumptions`.
- `findings`: `{ id, type, severity, certainty, taskId, title, detail, evidence, assumptions }`,
  most serious first. Types: `OVERDUE`, `BLOCKED`, `DUE_SOON`, `PROJECTED_LATE`,
  `DOWNSTREAM_IMPACT`, `MISSING_SCHEDULE_DATA`.
- `schedule`: per task `{ projectedStart, projectedFinish, durationDays, durationSource,
slackDays, onCriticalPath }`; dates are null when they can't be known.

Rules and the model: [risk-engine.md](risk-engine.md). Schemas: `packages/shared/src/risks.ts`.

## AI planner (M6)

Under `/orgs/:orgSlug`. Drafts belong to the member who generated them: anyone else gets 404.

| Method | Path                 | Permission       | Body                                         | Success                                         |
| ------ | -------------------- | ---------------- | -------------------------------------------- | ----------------------------------------------- |
| GET    | `/ai`                | `workspace.read` | –                                            | `200 { ai: { enabled, provider, isDemo } }`     |
| POST   | `/plans`             | `plan.generate`  | `{ brief }` (20–4,000 characters)            | `201 { draft }`                                 |
| GET    | `/plans/:id`         | `plan.generate`  | –                                            | `200 { draft }`                                 |
| POST   | `/plans/:id/accept`  | `plan.generate`  | `{ plan, status?, startDate?, targetDate? }` | `201 { project }`, or `200` if already accepted |
| POST   | `/plans/:id/discard` | `plan.generate`  | –                                            | `200 { draft }`                                 |

- A `plan` is `{ projectName, description, tasks: [{ key, title, description, estimatedDays,
isMilestone, priority }], dependencies: [{ before, after }], assumptions }`. Tasks are
  referred to by plan-local keys (`t1`, `t2`, ...) because they don't exist yet. Up to 50 tasks
  and 200 links.
- Generating never creates project data. Accepting re-validates the (possibly edited) plan
  (`400 VALIDATION_ERROR` with `plan.*` paths, e.g. a loop) and creates the project, its tasks
  and links in one transaction. Accepting twice returns the same project (`200`), never a
  second one. A discarded draft can't be accepted (`409 CONFLICT`).
- `POST /plans` can also return `429 RATE_LIMITED`, `502 AI_INVALID_OUTPUT` or
  `503 AI_UNAVAILABLE`.

Schemas: `packages/shared/src/planner.ts`.

## Explanations and proposals (M7)

Under `/orgs/:orgSlug/projects/:projectId`. `?today=YYYY-MM-DD` is the caller's local date, as
for `/risks`.

| Method | Path                     | Permission                        | Success                                      |
| ------ | ------------------------ | --------------------------------- | -------------------------------------------- |
| GET    | `/risks/explanation`     | `workspace.read`                  | `200 { explanation }` (null if none yet)     |
| POST   | `/risks/explanation`     | `risk.explain` (Owner, Member)    | `201 { explanation }`                        |
| GET    | `/proposals`             | `workspace.read`                  | `200 { proposals }` (newest first, up to 50) |
| POST   | `/proposals/suggest`     | `proposal.create` (Owner, Member) | `201 { proposal }`                           |
| POST   | `/proposals`             | `proposal.create`                 | `201 { proposal }` (written by hand)         |
| POST   | `/proposals/:id/approve` | `proposal.decide` (Owner)         | `200 { proposal }`                           |
| POST   | `/proposals/:id/reject`  | `proposal.decide` (Owner)         | `200 { proposal }`                           |

**Explanations.** The engine's findings are stored as a snapshot (`risk_analyses` +
`risk_findings`) and sent to the AI as evidence. The reply must cite only those findings (by
id) and explain every critical one; invalid replies are retried as usual. If the AI fails, is
off, or the workspace is over its hourly limit, Orbit's built-in summary of the same findings
is returned instead (`provider: "fallback"`), so this endpoint never fails because of the AI.
`stale` is true when the project changed after the explanation was written, or it's a new day.

**Proposals.** A `changes` list of `{ op: "UPDATE_TASK", taskId, set }` or
`{ op: "UPDATE_PROJECT", set }`. Allowed fields only: task `startDate`, `dueDate`,
`estimatedDays`, `priority`, `assigneeId`; project `targetDate`. The server pins each change to
the record's current `expectedVersion`. AI proposals also may not reassign tasks, may not give an
estimate to a task without one, and may not use dates in the past.

- `suggest` returns `409 CONFLICT` when nothing is late or overdue, and the usual
  `429` / `502` / `503` AI errors (no fallback: a fix must come from the evidence or not at all).
- `approve` locks the proposal and its records and applies every change in one transaction.
  Approving twice (even at the same moment) applies it once; the second call returns the
  proposal as it is. If any record changed since: `409 PROPOSAL_STALE`, the proposal is marked
  `STALE`, nothing is applied. A change that breaks a rule: `400`, nothing applied, still
  `PENDING`. A decided proposal stays decided.

Schemas: `packages/shared/src/explanations.ts`, `packages/shared/src/proposals.ts`.

# Orbit — Product Requirements

Status: **Draft for review** · Phase 0 · Last updated 2026-11-28

## 1. Problem

Small engineering teams track tasks in tools that store _facts_ (status, due date, assignee)
but not the _consequences_ of those facts. When one task slips, nobody can quickly answer:
what else slips with it, which deadline is now at risk, how sure are we, and what should we do?

## 2. Product

Orbit is a multi-tenant project workspace where:

1. Tasks and their **finish-to-start dependencies** form a directed acyclic graph (DAG).
2. A **deterministic risk engine** (no AI) walks that graph and produces risk findings, each
   with the evidence behind it and an explicit certainty level.
3. **AI explains** the findings in plain language and **drafts** project plans and corrective
   proposals — but only as structured data that the application validates.
4. **Humans approve** every consequential change. Approvals are enforced by the backend.
5. Every significant change is written to an **append-only activity log**.

Principle: Orbit must be fully usable with the AI provider switched off.

## 3. Users and roles

Target: small software teams, student teams, founders, project managers.

| Role   | Summary                                                                             |
| ------ | ----------------------------------------------------------------------------------- |
| OWNER  | Full control: members, invite code, all project actions, **approves proposals**     |
| MEMBER | Creates and edits projects, tasks, dependencies; generates plans; creates proposals |
| VIEWER | Read-only access to the workspace                                                   |

Full permission matrix: [security notes in architecture.md](architecture.md#6-authorization-model).

## 4. MVP scope (P0)

| #   | Capability                              | Notes                                                                                      |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Email/password auth, sessions           | Server-side sessions in httpOnly cookies (ADR-0003)                                        |
| 2   | Organizations, memberships, invite code | One membership per user per org                                                            |
| 3   | Projects and tasks                      | Status, priority, assignee, start/due dates, estimate, milestone flag                      |
| 4   | Dependency graph                        | Add/remove edges; reject self-edges, duplicates, cross-project edges, cycles               |
| 5   | Risk engine                             | Blocked, overdue, due-soon, projected-late, downstream impact, missing data, critical path |
| 6   | AI project planner                      | Brief → structured draft → user edits → accept creates project atomically                  |
| 7   | AI risk explanation                     | Explains engine evidence only; falls back to deterministic findings                        |
| 8   | Change proposals                        | AI- or user-authored; OWNER approves; stale and duplicate application prevented            |
| 9   | Activity log                            | Written in the same transaction as the change it records                                   |
| 10  | Quality                                 | Tests, docs, CI, deployment, demo script, benchmarks                                       |

### Explicitly out of scope (deferred)

Realtime/WebSockets, Redis/BullMQ queues, comments, email notifications, search, GitHub
integration, meeting transcription, vector search/RAG, billing, SSO/OAuth, ADMIN role,
non-finish-to-start dependency types, working-day calendars.

Stretch goal only if MVP is complete: paste meeting notes → proposed tasks (reuses planner).

## 5. Key user journeys

1. **Onboard** — register → create workspace (becomes OWNER) → share invite code → teammate joins as MEMBER.
2. **Plan** — paste a launch brief → review generated tasks, estimates, dependencies, assumptions → edit → accept → project exists with its graph.
3. **Track** — update statuses and dates on a task board; see the dependency graph.
4. **Disrupt** — mark _Authentication API_ delayed 3 days with a reason → activity event recorded.
5. **Understand** — risk panel shows _Payments_ and _Release testing_ projected late, the path that causes it, the assumptions used, and what data is missing.
6. **Respond** — ask Orbit for a corrective action → a proposal lists exact field changes, affected tasks, evidence, uncertainty.
7. **Approve** — OWNER approves → changes apply in one transaction → activity log shows the full story.

## 6. Acceptance criteria (Definition of Done for the MVP)

Each item must be demonstrated by an automated test, not only by the UI.

**Auth and tenancy**

- [ ] A user can register, sign in, sign out; passwords are hashed (argon2id); sessions are revocable.
- [ ] A user in org A receives `404` for any org B resource (read or write) — tested for projects, tasks, dependencies, proposals, activity.
- [ ] A VIEWER receives `403` for every mutating endpoint; a MEMBER receives `403` when approving a proposal.

**Tasks and graph**

- [ ] Task updates require the current `version`; a stale version returns `409 CONFLICT`.
- [ ] Assignee must be a member of the task's organization.
- [ ] Adding an edge that would create a cycle returns `422 DEPENDENCY_CYCLE` with the cycle path, and nothing is persisted.
- [ ] Self-edges, duplicates and cross-project edges are rejected (by service _and_ database constraint).

**Risk engine**

- [ ] Runs without any AI provider configured.
- [ ] Every finding includes: type, severity, certainty (`CONFIRMED` / `PROJECTED` / `POSSIBLE`), affected task, evidence (task IDs, dates, edges), and assumptions.
- [ ] Missing estimates are reported as uncertainty, never filled with invented numbers.
- [ ] Covered by unit tests for: linear chain, branching graph, multiple prerequisites, completed predecessor, overdue task, missing data, multi-downstream impact, 10k-node synthetic graph.

**AI**

- [ ] All AI output is parsed and validated against Zod schemas; invalid output is retried at most 2 times, then a clear error is returned.
- [ ] Generated plans are never persisted as project data until the user accepts the reviewed draft.
- [ ] With the provider disabled or failing, all non-AI features work and the risk panel shows deterministic findings plus a notice.
- [ ] Automated tests use the mock provider only.

**Proposals**

- [ ] Only OWNER can approve; approval re-validates and applies all changes in one transaction.
- [ ] If any referenced entity changed since the proposal was created, approval returns `409 PROPOSAL_STALE` and the proposal becomes `STALE`.
- [ ] Approving the same proposal twice (including concurrently) applies it exactly once.

**Activity**

- [ ] Every create/update/delete of projects, tasks, dependencies, plans and proposals writes an activity event in the same transaction.

**Delivery**

- [ ] Fresh clone → documented steps → running app with seeded demo data.
- [x] CI runs lint, typecheck, unit, integration and e2e tests on every PR.
- [ ] Deployed to Render + Neon; the demo script runs end to end on the deployed app.
- [x] Benchmarks in `docs/benchmarks.md` contain measured numbers with environment details.

## 7. Non-functional requirements

- Strict TypeScript; no `any` except at justified boundaries.
- Consistent error format: `{ "error": { "code": "TASK_NOT_FOUND", "message": "...", "requestId": "..." } }`.
- Paginated list endpoints (cursor-based).
- Structured JSON logs with request IDs; never log passwords, tokens, API keys, or prompt content.
- Rate limits on auth and AI endpoints.
- Accessible UI: keyboard navigable, labelled controls, sufficient contrast.

## 8. Honest-metrics rule

No number appears in the README, resume, or UI unless it was measured, with the method documented.

# Security

Describes what is implemented. Limitations are listed honestly at the end.

## Authentication (M2)

| Concern             | Implementation                                                                                                                                                       | Where                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Password storage    | argon2id, per-password random salt, OWASP minimum parameters (19 MiB, t=2, p=1)                                                                                      | `apps/api/src/lib/crypto.ts`  |
| Password policy     | 10–128 characters, no composition rules (NIST SP 800-63B); upper bound limits hashing cost                                                                           | `packages/shared/src/auth.ts` |
| Account enumeration | Login returns the same `INVALID_CREDENTIALS` error, and runs one argon2 verify against a dummy hash for unknown emails, so timing is similar                         | `auth.service.ts`             |
| Sessions            | 256-bit random token in an `orbit_session` cookie; only its SHA-256 is stored; 7-day expiry; deleted on logout; expired rows deleted when seen                       | `modules/auth/sessions.ts`    |
| Cookie flags        | `HttpOnly` (no JS access), `SameSite=Lax` (not sent on cross-site POST), `Secure` in production, `Path=/`                                                            | `auth.routes.ts`              |
| CSRF                | SameSite=Lax, plus mutating requests with a body must be `application/json` (HTML forms can't send that cross-site without a CORS preflight, and no CORS is enabled) | `middleware/security.ts`      |
| Brute force         | In-memory rate limit: 20 attempts per IP per 15 minutes on register, login and join                                                                                  | `middleware/security.ts`      |

## Authorization and tenant isolation (M2)

- Workspace routes are `/api/orgs/:orgSlug/...`. `loadWorkspace` looks up **the caller's own
  membership** in the org with that slug. The organization id and role used by every later step
  come from that row, never from the request.
- A workspace that exists but that you aren't a member of returns the **same 404** as one that
  doesn't exist (tested), so other tenants' workspaces can't be discovered.
- Roles are checked against one permission matrix (`packages/shared/src/permissions.ts`) that both
  the API (enforcement) and the UI (showing or hiding buttons) read. Hiding a button is never the
  security boundary. Integration tests call the API directly as MEMBER and VIEWER to prove the
  server refuses.
- Targets are scoped too: changing a member's role looks the target up _within the caller's
  workspace_, so a real user id from another tenant still returns 404 (tested).
- **Last owner:** a workspace always keeps at least one OWNER. Role changes and removals lock the
  organization row (`SELECT … FOR NO KEY UPDATE`) first, so two owners demoting each other at the same
  moment can't leave zero owners (tested concurrently).
- **Invite codes** are 128-bit random values, visible only to OWNERs, and replaceable. Replacing a
  code invalidates the old one immediately.

## Projects and tasks (M3)

- Projects are looked up by `(id, organization_id = the caller's workspace)`, and tasks by
  `(id, project_id)` after that. A real id from another workspace is a 404 (tested).
- **Composite foreign key** `tasks(project_id, organization_id) → projects(id, organization_id)`:
  even a buggy query can't store a task whose workspace differs from its project's (tested by
  writing to the database directly).
- Assignees must be members. The assignment reads the membership row `FOR SHARE`, and member
  removal deletes that row before unassigning tasks, so an assignment racing a removal can't
  leave a task assigned to someone who left (tested concurrently).
- Writes need `project.write`; deleting a whole project needs `project.delete` (OWNER).
- Dependency links (M4): both ends must be in the same project, enforced by two composite
  foreign keys sharing `project_id`. Link changes lock the project row so concurrent requests
  can't together create a cycle (tested).
- History is append-only: no API updates or deletes activity events.

## Data handling

- Request logs record method, URL, status, duration and request id: no headers, no bodies.
  Logger redaction also removes `cookie`, `authorization`, `set-cookie`, and any `password`,
  `passwordHash`, `token` or `apiKey` field, as a safety net.
- Config errors name the variable but never print its value.
- Errors return `{ code, message, requestId }`; stack traces and SQL never reach the client.
- Personal data stored: name, email, password hash. Nothing else.

## AI (M6)

- **What leaves the server:** only the project brief the user typed, inside a fixed prompt.
  No ids, names, emails, credentials or other workspace data. The planner page tells users
  not to put personal or confidential details in a brief.
- **Provider terms:** the Gemini API's free tier lets Google use prompts and responses to
  improve its products. Use a paid key, or keep AI off (`AI_PROVIDER=off`), for confidential
  projects.
- **The key:** read from `GEMINI_API_KEY` only, sent in the `x-goog-api-key` header (never in
  a URL, which could end up in logs), never logged (`*.apiKey` is redacted) and never printed
  in a config error. It belongs in `apps/api/.env`, which git ignores.
- **Untrusted output:** AI output is parsed and validated (schema, then meaning: unique keys,
  links only between tasks in the plan, no loops). It only ever becomes a _draft_; a person
  reviews it, and the server validates the accepted plan again. The model has no tools and
  can't read or change data.
- **Prompt injection:** the brief goes inside `<brief>` tags and the instructions say to treat
  it as data. Even if a brief talks the model into odd output, the worst case is a strange
  draft the user can discard.
- **Logs without content:** `ai_requests` records provider, model, status, attempts, latency
  and token counts, never prompt or reply text. Provider error bodies are never read into
  errors or logs; only a safe code (`TIMEOUT`, `HTTP_429`, ...) is stored.
- **Cost guard:** at most `AI_RATE_LIMIT_PER_HOUR` calls per workspace (default 30), counted
  from `ai_requests`; each call is bounded by `AI_TIMEOUT_MS` (default 30 s) and 3 attempts.
- **Access:** generating, reading, accepting and discarding drafts need `plan.generate`
  (Owner or Member); drafts are visible only to their author, and other workspaces get 404.

## Security headers (M8)

`middleware/headers.ts` (helmet) on every response:

- **Content Security Policy:** scripts, fonts and connections only from Orbit's own origin;
  no inline scripts, no `eval`, no CDNs; no plugins (`object-src 'none'`); no framing by other
  sites (`frame-ancestors 'none'`); forms post only to Orbit. Inline `style` attributes are
  allowed because React uses them for small dynamic values; they can't run code. Checked
  against every screen on a local production build: no violations.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options`, and in
  production HSTS (one year) plus `upgrade-insecure-requests`.

**Session expiry in the web app:** any `401 UNAUTHENTICATED` (expired session, or signed out in
another tab) clears the cached user and sends the person to sign-in, which then returns them to
the page they were on. The return path must start with a single `/`, so it can't be turned into
an open redirect. Signing in also drops every cached response from the previous session.

## Explanations and proposals (M7)

- **Evidence only:** the AI receives the engine's findings, the forecast and task fields
  (titles, dates, estimates, status, assignee display names), never emails, ids of other
  workspaces or credentials. Explanations must cite only findings the engine produced.
- **Nothing changes without an owner:** a proposal is data. Only `proposal.decide` (Owner)
  applies it, server-side, re-validating every change against the current records and the
  normal task rules (including that an assignee is a member). An allow-list limits which fields
  can change at all.
- **Exactly once, never stale:** row locks plus version pinning; see `docs/architecture.md §9`.
- **No invented numbers:** AI proposals can't give an estimate to a task that has none.

## Database-level safeguards

- Unique indexes: email, organization slug, invite code, (organization, user) membership, token hash.
- CHECK constraints: emails stored lower-case; slugs URL-safe.
- Foreign keys cascade sessions and memberships when a user or organization is deleted.

## Known limitations

| Limitation                                        | Impact                                                                      | Possible fix                                                                  |
| ------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Rate limits are in memory, per process            | Multiple instances would each allow the full limit; limits reset on restart | Redis-backed store                                                            |
| Rate limiting is per IP only                      | Users behind one NAT share a limit; a botnet spreads attempts across IPs    | Also limit per account/email                                                  |
| No email verification or password reset           | Anyone can register any address; a forgotten password can't be recovered    | Email provider + verification tokens                                          |
| Fixed session expiry, no "sign out everywhere" UI | A stolen cookie works until expiry or logout                                | Sliding expiry; revoke-all endpoint                                           |
| Invite code is a shared secret                    | Anyone holding it can join as MEMBER                                        | Per-person, expiring invites                                                  |
| No Postgres Row-Level Security                    | Isolation relies on application queries (heavily tested) plus FKs           | RLS policies (ADR-0006)                                                       |
| Public demo accounts (`SHOW_DEMO_ACCOUNTS=true`)  | Anyone can sign in as the demo Owner and change or delete the demo data     | Re-seed with `--reset`; read-only demo mode, or a fresh workspace per visitor |

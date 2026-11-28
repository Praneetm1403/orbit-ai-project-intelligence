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

| Status | Codes                                                                                              |
| ------ | -------------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`, `INVALID_JSON`                                                                 |
| 401    | `UNAUTHENTICATED`, `INVALID_CREDENTIALS`                                                           |
| 403    | `FORBIDDEN` (member of the workspace, but the role lacks permission)                               |
| 404    | `NOT_FOUND` (also for workspaces you aren't a member of), `ROUTE_NOT_FOUND`, `INVALID_INVITE_CODE` |
| 409    | `EMAIL_TAKEN`, `SLUG_TAKEN`, `ALREADY_MEMBER`, `LAST_OWNER`, `CONFLICT`                            |
| 413    | `PAYLOAD_TOO_LARGE` (bodies over 100 kB)                                                           |
| 415    | `UNSUPPORTED_MEDIA_TYPE` (mutating bodies must be JSON)                                            |
| 429    | `RATE_LIMITED`                                                                                     |
| 503    | `DATABASE_UNAVAILABLE`                                                                             |
| 500    | `INTERNAL_ERROR`                                                                                   |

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

### Example: change a member's role

```bash
curl -i -X PATCH http://localhost:3000/api/orgs/acme/members/<userId> \
  -H 'Content-Type: application/json' -b 'orbit_session=<token>' \
  -d '{"role":"VIEWER"}'
```

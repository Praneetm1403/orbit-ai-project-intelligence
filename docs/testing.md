# Testing

Only tests that exist are listed here. Counts are updated when tests are added.

## Test layers

| Layer             | Tool                                 | Location                           | Needs DB?          | Command                     |
| ----------------- | ------------------------------------ | ---------------------------------- | ------------------ | --------------------------- |
| Unit (API)        | Vitest + Supertest                   | `apps/api/src/**/*.test.ts`        | No                 | `npm test -w @orbit/api`    |
| Unit (shared)     | Vitest                               | `packages/shared/src/**/*.test.ts` | No                 | `npm test -w @orbit/shared` |
| Component (web)   | Vitest + Testing Library + jsdom     | `apps/web/src/**/*.test.tsx`       | No                 | `npm test -w @orbit/web`    |
| Integration (API) | Vitest + Supertest + real PostgreSQL | `apps/api/src/**/*.int.test.ts`    | Yes (`orbit_test`) | `npm run test:int`          |
| End-to-end        | Playwright                           | `e2e/`                             | Yes                | _added in M8_               |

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

Totals after M2: **39 unit/component tests (12 shared, 21 API, 6 web), 38 integration tests.**

## Mocking policy

- Unit tests replace external dependencies with small fakes (e.g. a fake DB with only `$queryRaw`).
- Integration tests use a real PostgreSQL. Never a mocked ORM.
- AI calls (from M6) always use `MockProvider` in automated tests. Real-provider tests will be
  opt-in and skipped when no API key is configured.

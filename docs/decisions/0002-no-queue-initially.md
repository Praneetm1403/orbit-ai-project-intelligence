# ADR-0002: Synchronous AI calls, no Redis/BullMQ (yet)

**Status:** Proposed · 2026-11-28

## Context

AI calls take seconds. A job queue (Redis + BullMQ) would let them run in the background, but
adds a second datastore, a worker process, job states, and duplicate-execution handling.

## Decision

Call the provider inside the request with a 30 s timeout and at most 2 retries for invalid
output. Record every call in an `ai_requests` table. The UI shows a progress state.

## Consequences

- Far less infrastructure to build, deploy and explain.
- A slow provider holds an HTTP request open; acceptable at demo scale, and rate limits cap
  concurrency per user.
- **When to revisit:** if AI calls regularly exceed ~30 s, or we add work that must survive a
  restart (batch notifications, integrations). The `ai_requests` table is already shaped like
  a job record, so moving to a queue later is incremental.

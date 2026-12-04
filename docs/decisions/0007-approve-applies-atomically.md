# ADR-0007: Approving a proposal applies it in the same transaction

**Status:** Accepted · 2026-11-28 · implemented in M7 (2026-12-02)

## Context

The brief lists approve and apply as separate steps. Keeping an `APPROVED`-but-not-applied
state creates a window where data changes after approval, plus a second action to coordinate.

## Decision

`POST /proposals/:id/approve` locks the proposal row, re-validates every change against current
data and versions, applies all changes, writes activity events, and marks the proposal `APPLIED`
— all in one transaction. States: `PENDING → APPLIED | REJECTED | STALE`.

## Consequences

- Exactly-once application comes from the row lock + status check, with no extra idempotency key.
- The approver sees the final result immediately.
- If scheduled or deferred application is needed later, an `APPROVED` state can be added.

# ADR-0005: A simple, explicit scheduling model

**Status:** Proposed · 2026-11-28

## Context

"Launch slips by 3 days" is only a valid claim if the model and data support it. Real
schedulers (working calendars, resource levelling, lag) are complex and hard to explain.

## Decision

- Calendar days, finish-to-start dependencies, zero lag, unlimited resources.
- Duration comes from `estimatedDays`; else inferred from `dueDate − startDate` (flagged
  _inferred_); else **unknown**.
- Forward pass over a topological order; unknown duration produces an _unknown_ finish that
  propagates downstream as uncertainty, never as an invented number.
- Each finding states its certainty: `CONFIRMED` (a fact, e.g. date passed), `PROJECTED`
  (computed from complete data), `POSSIBLE` (path contains unknowns).

## Consequences

- Easy to explain and test; every number in a finding can be traced to inputs.
- Ignores weekends and assignee capacity; documented as a known limitation in the UI.

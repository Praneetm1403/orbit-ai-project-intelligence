# ADR-0004: Compute risks on read; persist snapshots when they're cited

**Status:** Accepted · 2026-11-28 · implemented in M7 (2026-12-02)

## Context

Risks must reflect the latest tasks, dates and edges. Recomputing and storing findings after
every write adds write amplification and the risk of stale stored findings. But AI explanations
and proposals must point at the exact facts they were based on.

## Decision

- `GET /risks` runs the pure engine on freshly loaded project data every time.
- A `risk_analyses` snapshot (with its `risk_findings`) is persisted when an AI explanation or a
  change proposal is generated, or when a user marks the project as reviewed.
- "What changed since last review" diffs the current result against the latest snapshot.

## Consequences

- Findings shown in the UI can never be stale.
- Cost per read is O(V + E) in memory plus two queries; to be confirmed by benchmark (M5).
- If benchmarks show it's too slow for large projects, cache by a hash of the project's
  `updated_at` values.

# ADR-0001: Modular monolith

**Status:** Proposed · 2026-11-28

## Context

One developer, 10–15 hours a week, a product whose key operations (accepting a plan, applying a
proposal) must change several kinds of data atomically.

## Decision

A single Express process with modules separated by folder (`routes → service → repo`), one
PostgreSQL database, and the risk engine as a pure package with no I/O.

## Consequences

- Cross-module operations are ordinary database transactions — no distributed consistency problem.
- One deploy, one log stream, simple local setup.
- Modules can't be scaled independently. Acceptable: nothing here needs it. If AI work ever
  dominated load, the AI module could move behind a queue first (see ADR-0002).

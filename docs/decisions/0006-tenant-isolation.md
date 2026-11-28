# ADR-0006: Tenant isolation in two layers

**Status:** Proposed · 2026-11-28

## Context

One database holds every organization's data. A single missing `WHERE organization_id = ?`
would leak data across tenants.

## Decision

1. **Application layer.** Routes are `/api/orgs/:orgSlug/...`. Middleware resolves the membership
   from the session user + slug; services receive `organizationId` only from that membership.
   Every repository function requires `organizationId` as a parameter.
2. **Database layer.** Child rows carry `organization_id`, and composite foreign keys make
   cross-tenant links impossible: e.g. `tasks(project_id, organization_id)` references
   `projects(id, organization_id)`, and `task_dependencies(predecessor_id, project_id)` references
   `tasks(id, project_id)` so both ends of an edge must be in the same project.

Non-members receive `404`, not `403`, so the existence of other tenants' resources is not revealed.

## Alternatives considered

- **Postgres Row-Level Security**: strongest guarantee, but awkward with Prisma's connection
  pooling and harder to debug. Noted as a future hardening step.
- **Database per tenant**: operationally heavy for a free-tier deployment.

## Consequences

- Integration tests with two organizations verify every resource type.
- Slightly wider indexes (composite keys).

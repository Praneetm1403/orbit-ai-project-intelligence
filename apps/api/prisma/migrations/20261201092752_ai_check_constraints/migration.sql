-- Constraints Prisma's schema language can't express (see docs/database.md).

-- An accepted draft's project must belong to the draft's own workspace (ADR-0006).
-- SET NULL (project_id) clears only that column when the project is deleted (PostgreSQL 15+).
ALTER TABLE "plan_drafts"
  ADD CONSTRAINT "plan_drafts_project_same_org_fkey"
  FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects" ("id", "organization_id")
  ON DELETE SET NULL ("project_id");

ALTER TABLE "plan_drafts"
  ADD CONSTRAINT "plan_drafts_brief_length" CHECK (char_length("brief") BETWEEN 20 AND 4000),
  -- accepted_at is set exactly when the draft is accepted.
  ADD CONSTRAINT "plan_drafts_accepted_at" CHECK (("status" = 'ACCEPTED') = ("accepted_at" IS NOT NULL));

ALTER TABLE "ai_requests"
  ADD CONSTRAINT "ai_requests_attempts" CHECK ("attempts" BETWEEN 1 AND 10),
  ADD CONSTRAINT "ai_requests_latency" CHECK ("latency_ms" >= 0),
  ADD CONSTRAINT "ai_requests_tokens" CHECK (
    ("input_tokens" IS NULL OR "input_tokens" >= 0) AND ("output_tokens" IS NULL OR "output_tokens" >= 0)
  );

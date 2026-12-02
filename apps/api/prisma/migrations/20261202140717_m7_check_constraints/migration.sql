-- Constraints Prisma's schema language can't express (see docs/database.md).

ALTER TABLE "risk_findings"
  ADD CONSTRAINT "risk_findings_severity" CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  ADD CONSTRAINT "risk_findings_certainty" CHECK ("certainty" IN ('CONFIRMED', 'PROJECTED', 'POSSIBLE'));

-- An explanation snapshot carries its explanation and the provider that wrote it.
ALTER TABLE "risk_analyses"
  ADD CONSTRAINT "risk_analyses_explanation" CHECK (
    ("trigger" = 'EXPLANATION') = ("explanation" IS NOT NULL AND "provider" IS NOT NULL)
  );

ALTER TABLE "change_proposals"
  -- applied_at is set exactly when the proposal was applied (docs/database.md).
  ADD CONSTRAINT "change_proposals_applied_at" CHECK (("status" = 'APPLIED') = ("applied_at" IS NOT NULL)),
  -- Every decided proposal records who decided and when; a pending one has neither.
  ADD CONSTRAINT "change_proposals_decided" CHECK (
    ("status" IN ('APPLIED', 'REJECTED')) = ("decided_at" IS NOT NULL AND "decided_by_id" IS NOT NULL)
    OR ("status" = 'STALE')
  ),
  ADD CONSTRAINT "change_proposals_changes_array" CHECK (jsonb_typeof("changes") = 'array' AND jsonb_array_length("changes") BETWEEN 1 AND 20),
  ADD CONSTRAINT "change_proposals_text" CHECK (char_length("title") BETWEEN 1 AND 160 AND char_length("rationale") BETWEEN 1 AND 2000);

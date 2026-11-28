-- Rules Prisma's schema language can't express. They back up the service-layer checks:
-- if a bug ever skips validation, the database still refuses the bad row.

ALTER TABLE "projects"
  ADD CONSTRAINT "projects_name_length" CHECK (char_length("name") BETWEEN 1 AND 120),
  ADD CONSTRAINT "projects_date_order" CHECK ("target_date" IS NULL OR "start_date" IS NULL OR "target_date" >= "start_date"),
  ADD CONSTRAINT "projects_version_positive" CHECK ("version" >= 1);

ALTER TABLE "tasks"
  ADD CONSTRAINT "tasks_title_length" CHECK (char_length("title") BETWEEN 1 AND 200),
  ADD CONSTRAINT "tasks_date_order" CHECK ("due_date" IS NULL OR "start_date" IS NULL OR "due_date" >= "start_date"),
  ADD CONSTRAINT "tasks_estimate_range" CHECK ("estimated_days" IS NULL OR "estimated_days" BETWEEN 0 AND 365),
  -- completed_at is set exactly when the task is DONE.
  ADD CONSTRAINT "tasks_completed_at_matches_status" CHECK (("status" = 'DONE') = ("completed_at" IS NOT NULL)),
  -- A milestone is a point in time: no duration.
  ADD CONSTRAINT "tasks_milestone_zero_estimate" CHECK (NOT "is_milestone" OR COALESCE("estimated_days", 0) = 0),
  ADD CONSTRAINT "tasks_version_positive" CHECK ("version" >= 1);

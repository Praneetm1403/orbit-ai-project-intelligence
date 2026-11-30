-- A task can't depend on itself (a one-node cycle). Longer cycles are prevented by the
-- service, under a per-project row lock, because a CHECK can only see one row at a time.
ALTER TABLE "task_dependencies"
  ADD CONSTRAINT "task_dependencies_no_self_edge" CHECK ("predecessor_id" <> "successor_id");

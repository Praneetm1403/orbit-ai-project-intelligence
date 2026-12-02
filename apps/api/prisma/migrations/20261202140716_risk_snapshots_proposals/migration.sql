-- CreateEnum
CREATE TYPE "risk_analysis_trigger" AS ENUM ('EXPLANATION', 'PROPOSAL', 'REVIEW');

-- CreateEnum
CREATE TYPE "proposal_source" AS ENUM ('AI', 'USER');

-- CreateEnum
CREATE TYPE "proposal_status" AS ENUM ('PENDING', 'APPLIED', 'REJECTED', 'STALE');

-- DropForeignKey
ALTER TABLE "plan_drafts" DROP CONSTRAINT "plan_drafts_project_same_org_fkey";

-- CreateTable
CREATE TABLE "risk_analyses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "trigger" "risk_analysis_trigger" NOT NULL,
    "engine_version" TEXT NOT NULL,
    "as_of_date" DATE NOT NULL,
    "summary" JSONB NOT NULL,
    "explanation" JSONB,
    "provider" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_findings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "analysis_id" UUID NOT NULL,
    "finding_key" TEXT NOT NULL,
    "task_id" UUID,
    "risk_type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "certainty" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "assumptions" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "change_proposals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source" "proposal_source" NOT NULL,
    "title" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "assumptions" JSONB NOT NULL DEFAULT '[]',
    "risk_analysis_id" UUID,
    "provider" TEXT,
    "status" "proposal_status" NOT NULL DEFAULT 'PENDING',
    "created_by_id" UUID NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "applied_at" TIMESTAMPTZ(3),
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "change_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "risk_analyses_project_id_trigger_created_at_idx" ON "risk_analyses"("project_id", "trigger", "created_at" DESC);

-- CreateIndex
CREATE INDEX "risk_findings_analysis_id_idx" ON "risk_findings"("analysis_id");

-- CreateIndex
CREATE INDEX "change_proposals_project_id_status_created_at_idx" ON "change_proposals"("project_id", "status", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "risk_analyses" ADD CONSTRAINT "risk_analyses_project_id_organization_id_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_analyses" ADD CONSTRAINT "risk_analyses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_findings" ADD CONSTRAINT "risk_findings_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "risk_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_proposals" ADD CONSTRAINT "change_proposals_project_id_organization_id_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_proposals" ADD CONSTRAINT "change_proposals_risk_analysis_id_fkey" FOREIGN KEY ("risk_analysis_id") REFERENCES "risk_analyses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_proposals" ADD CONSTRAINT "change_proposals_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_proposals" ADD CONSTRAINT "change_proposals_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

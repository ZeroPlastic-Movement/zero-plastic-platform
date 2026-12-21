-- Project Excellence Rating System (ZPERS), requested 21 Dec 2026. Adds tables only; existing data is untouched.
-- Projects without an evaluation are shown as Not evaluated (never as zero).
-- CreateEnum
CREATE TYPE "ProjectReachLevel" AS ENUM ('FACULTY', 'UNIVERSITY', 'COMMUNITY', 'DISTRICT', 'PROVINCIAL', 'NATIONAL', 'INTERNATIONAL');

-- CreateEnum
CREATE TYPE "ExcellenceReportStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CLARIFICATION_REQUESTED', 'RESUBMITTED', 'ACCEPTED');

-- CreateEnum
CREATE TYPE "EvaluationStage" AS ENUM ('EVIDENCE_VERIFICATION', 'DISCUSSION_SCHEDULED', 'DISCUSSION_COMPLETED', 'IN_PROGRESS', 'PENDING_MODERATION', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "FrameworkStatus" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "AssignmentStatus" AS ENUM ('ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'REMOVED');

-- CreateEnum
CREATE TYPE "ConflictDeclaration" AS ENUM ('NONE_DECLARED', 'NO_CONFLICT', 'CONFLICT');

-- CreateEnum
CREATE TYPE "RevisionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'PARTIALLY_VERIFIED', 'NOT_VERIFIED');

-- CreateEnum
CREATE TYPE "ClarificationStatus" AS ENUM ('OPEN', 'RESPONDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'NOT_COMPLETED');

-- CreateEnum
CREATE TYPE "ComplianceCategory" AS ENUM ('FINANCIAL_MISCONDUCT', 'FABRICATED_IMPACT', 'MISLEADING_ATTENDANCE', 'ENVIRONMENTAL_DAMAGE', 'IMPROPER_WASTE_DISPOSAL', 'SAFETY_VIOLATION', 'MISREPRESENTATION', 'ETHICAL_MISCONDUCT', 'OTHER');

-- CreateEnum
CREATE TYPE "ComplianceStatus" AS ENUM ('OPEN', 'UNDER_INVESTIGATION', 'SUBSTANTIATED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "AwardLevel" AS ENUM ('PROJECT', 'CLUB');

-- CreateEnum
CREATE TYPE "AwardCandidateStatus" AS ENUM ('SHORTLISTED', 'WINNER', 'NOT_SELECTED');

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "category" TEXT,
ADD COLUMN     "reachLevel" "ProjectReachLevel",
ADD COLUMN     "subcategory" TEXT;

-- CreateTable
CREATE TABLE "evaluation_frameworks" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "status" "FrameworkStatus" NOT NULL DEFAULT 'DRAFT',
    "config" JSONB NOT NULL,
    "effectiveFrom" TIMESTAMP(3),
    "notes" TEXT,
    "createdById" UUID,
    "activatedById" UUID,
    "activatedAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_frameworks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_panel_members" (
    "portalUserId" UUID NOT NULL,
    "isEvaluator" BOOLEAN NOT NULL DEFAULT true,
    "isModerator" BOOLEAN NOT NULL DEFAULT false,
    "addedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_panel_members_pkey" PRIMARY KEY ("portalUserId")
);

-- CreateTable
CREATE TABLE "project_proposals" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "documents" JSONB NOT NULL DEFAULT '[]',
    "lockedAt" TIMESTAMP(3),
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_objectives" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "objective" TEXT NOT NULL,
    "indicator" TEXT,
    "baseline" DECIMAL(14,2),
    "target" DECIMAL(14,2),
    "unit" TEXT,
    "method" TEXT,
    "targetDate" TIMESTAMP(3),
    "expectedOutcome" TEXT,
    "originalValues" JSONB,
    "lockedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_objectives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "objective_revisions" (
    "id" UUID NOT NULL,
    "objectiveId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "previous" JSONB,
    "proposed" JSONB,
    "reason" TEXT NOT NULL,
    "status" "RevisionStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "objective_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "excellence_reports" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "status" "ExcellenceReportStatus" NOT NULL DEFAULT 'DRAFT',
    "answers" JSONB NOT NULL DEFAULT '{}',
    "volunteerStats" JSONB NOT NULL DEFAULT '{}',
    "finance" JSONB NOT NULL DEFAULT '{}',
    "groups" JSONB NOT NULL DEFAULT '{}',
    "notApplicable" JSONB NOT NULL DEFAULT '{}',
    "declaration" JSONB,
    "declaredById" UUID,
    "declaredRole" TEXT,
    "declaredAt" TIMESTAMP(3),
    "round" INTEGER NOT NULL DEFAULT 0,
    "submittedAt" TIMESTAMP(3),
    "submittedById" UUID,
    "acceptedAt" TIMESTAMP(3),
    "lockVersion" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "excellence_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "excellence_report_versions" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "submittedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "excellence_report_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_files" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "section" TEXT,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" INTEGER,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "evidence_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impact_measurements" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "objectiveId" UUID,
    "presetKey" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "baseline" DECIMAL(14,2),
    "target" DECIMAL(14,2),
    "actual" DECIMAL(14,2),
    "qualitativeResult" TEXT,
    "unit" TEXT,
    "direction" TEXT NOT NULL,
    "dataType" TEXT NOT NULL,
    "method" TEXT,
    "evidenceIds" TEXT[],
    "remarks" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "impact_measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarification_requests" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "fields" TEXT[],
    "message" TEXT NOT NULL,
    "evidenceRequested" BOOLEAN NOT NULL DEFAULT false,
    "dueAt" TIMESTAMP(3),
    "status" "ClarificationStatus" NOT NULL DEFAULT 'OPEN',
    "response" TEXT,
    "respondedById" UUID,
    "respondedAt" TIMESTAMP(3),
    "raisedById" UUID NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clarification_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_evaluations" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "frameworkId" UUID NOT NULL,
    "stage" "EvaluationStage" NOT NULL DEFAULT 'EVIDENCE_VERIFICATION',
    "round" INTEGER NOT NULL DEFAULT 1,
    "dueAt" TIMESTAMP(3),
    "materialChangeAt" TIMESTAMP(3),
    "materialChangeAck" BOOLEAN NOT NULL DEFAULT true,
    "currentResultId" UUID,
    "publishedAt" TIMESTAMP(3),
    "publishedById" UUID,
    "archivedAt" TIMESTAMP(3),
    "lockVersion" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluator_assignments" (
    "id" UUID NOT NULL,
    "evaluationId" UUID NOT NULL,
    "portalUserId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "status" "AssignmentStatus" NOT NULL DEFAULT 'ASSIGNED',
    "conflict" "ConflictDeclaration" NOT NULL DEFAULT 'NONE_DECLARED',
    "conflictNote" TEXT,
    "conflictAt" TIMESTAMP(3),
    "internalNotes" TEXT,
    "submittedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "removedReason" TEXT,
    "assignedById" UUID NOT NULL,
    "lockVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluator_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "criterion_ratings" (
    "id" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "criterionKey" TEXT NOT NULL,
    "rating" INTEGER,
    "pending" BOOLEAN NOT NULL DEFAULT false,
    "comment" TEXT,
    "justification" TEXT,
    "evidenceRefs" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "criterion_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_flags" (
    "id" UUID NOT NULL,
    "evaluationId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "criterionKey" TEXT NOT NULL,
    "ratings" JSONB NOT NULL,
    "spread" INTEGER NOT NULL,
    "resolvedRating" INTEGER,
    "resolution" TEXT,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moderation_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_meetings" (
    "id" UUID NOT NULL,
    "evaluationId" UUID NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "format" TEXT NOT NULL,
    "place" TEXT,
    "evaluatorIds" TEXT[],
    "clubRepresentatives" JSONB NOT NULL DEFAULT '[]',
    "chairperson" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "answers" JSONB NOT NULL DEFAULT '[]',
    "internalNotes" TEXT,
    "clubFeedback" TEXT,
    "clarifications" TEXT,
    "followUpRequirements" TEXT,
    "verificationStatus" TEXT,
    "evidenceIds" TEXT[],
    "createdById" UUID NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_meetings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_verifications" (
    "id" UUID NOT NULL,
    "evaluationId" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "label" TEXT,
    "status" "VerificationStatus" NOT NULL,
    "note" TEXT,
    "verifiedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_results" (
    "id" UUID NOT NULL,
    "evaluationId" UUID NOT NULL,
    "frameworkId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "finalScore" DECIMAL(5,2) NOT NULL,
    "classification" TEXT NOT NULL,
    "criterionResults" JSONB NOT NULL,
    "pillarResults" JSONB NOT NULL,
    "evaluatorCount" INTEGER NOT NULL,
    "strengths" TEXT[],
    "improvements" TEXT[],
    "overallComments" TEXT NOT NULL,
    "recommendations" TEXT NOT NULL,
    "approvedById" UUID NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersededAt" TIMESTAMP(3),
    "supersededReason" TEXT,

    CONSTRAINT "evaluation_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_up_commitments" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "activity" TEXT NOT NULL,
    "responsible" TEXT,
    "dueDate" TIMESTAMP(3),
    "reviewDay" INTEGER,
    "expectedResult" TEXT,
    "indicator" TEXT,
    "status" "FollowUpStatus" NOT NULL DEFAULT 'PLANNED',
    "clubUpdate" TEXT,
    "evidenceIds" TEXT[],
    "verification" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMP(3),
    "verificationNote" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "follow_up_commitments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_flags" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "category" "ComplianceCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "serious" BOOLEAN NOT NULL DEFAULT true,
    "status" "ComplianceStatus" NOT NULL DEFAULT 'OPEN',
    "raisedById" UUID NOT NULL,
    "resolution" TEXT,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "compliance_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "award_configs" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "level" "AwardLevel" NOT NULL DEFAULT 'PROJECT',
    "method" TEXT NOT NULL DEFAULT 'WEIGHTED',
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "categories" TEXT[],
    "criteriaWeights" JSONB NOT NULL DEFAULT '{}',
    "minScore" DECIMAL(5,2),
    "minEvidence" INTEGER NOT NULL DEFAULT 0,
    "requireVerifiedImpact" BOOLEAN NOT NULL DEFAULT false,
    "minProjectCount" INTEGER NOT NULL DEFAULT 1,
    "tieBreak" TEXT NOT NULL DEFAULT 'FINAL_SCORE',
    "eligibilityNotes" TEXT,
    "approvalNotes" TEXT,
    "leaderboardVisible" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "award_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "award_candidates" (
    "id" UUID NOT NULL,
    "awardId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "selectionScore" DECIMAL(7,3) NOT NULL,
    "officialScore" DECIMAL(5,2),
    "sampleSize" INTEGER NOT NULL DEFAULT 1,
    "rank" INTEGER NOT NULL,
    "details" JSONB,
    "status" "AwardCandidateStatus" NOT NULL DEFAULT 'SHORTLISTED',
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "award_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_reminders" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "subjectId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_frameworks_version_key" ON "evaluation_frameworks"("version");

-- CreateIndex
CREATE INDEX "evaluation_frameworks_status_effectiveFrom_idx" ON "evaluation_frameworks"("status", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "project_proposals_projectId_key" ON "project_proposals"("projectId");

-- CreateIndex
CREATE INDEX "project_objectives_projectId_idx" ON "project_objectives"("projectId");

-- CreateIndex
CREATE INDEX "objective_revisions_objectiveId_idx" ON "objective_revisions"("objectiveId");

-- CreateIndex
CREATE INDEX "objective_revisions_status_idx" ON "objective_revisions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "excellence_reports_projectId_key" ON "excellence_reports"("projectId");

-- CreateIndex
CREATE INDEX "excellence_reports_status_idx" ON "excellence_reports"("status");

-- CreateIndex
CREATE UNIQUE INDEX "excellence_report_versions_reportId_version_key" ON "excellence_report_versions"("reportId", "version");

-- CreateIndex
CREATE INDEX "evidence_files_projectId_category_idx" ON "evidence_files"("projectId", "category");

-- CreateIndex
CREATE INDEX "impact_measurements_projectId_idx" ON "impact_measurements"("projectId");

-- CreateIndex
CREATE INDEX "impact_measurements_presetKey_unit_idx" ON "impact_measurements"("presetKey", "unit");

-- CreateIndex
CREATE INDEX "clarification_requests_projectId_status_idx" ON "clarification_requests"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_evaluations_projectId_key" ON "project_evaluations"("projectId");

-- CreateIndex
CREATE INDEX "project_evaluations_stage_idx" ON "project_evaluations"("stage");

-- CreateIndex
CREATE INDEX "evaluator_assignments_portalUserId_status_idx" ON "evaluator_assignments"("portalUserId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "evaluator_assignments_evaluationId_portalUserId_round_key" ON "evaluator_assignments"("evaluationId", "portalUserId", "round");

-- CreateIndex
CREATE UNIQUE INDEX "criterion_ratings_assignmentId_criterionKey_key" ON "criterion_ratings"("assignmentId", "criterionKey");

-- CreateIndex
CREATE UNIQUE INDEX "moderation_flags_evaluationId_round_criterionKey_key" ON "moderation_flags"("evaluationId", "round", "criterionKey");

-- CreateIndex
CREATE INDEX "evaluation_meetings_evaluationId_idx" ON "evaluation_meetings"("evaluationId");

-- CreateIndex
CREATE INDEX "evidence_verifications_evaluationId_subject_createdAt_idx" ON "evidence_verifications"("evaluationId", "subject", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_results_referenceNo_key" ON "evaluation_results"("referenceNo");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_results_evaluationId_round_key" ON "evaluation_results"("evaluationId", "round");

-- CreateIndex
CREATE INDEX "follow_up_commitments_projectId_idx" ON "follow_up_commitments"("projectId");

-- CreateIndex
CREATE INDEX "follow_up_commitments_dueDate_status_idx" ON "follow_up_commitments"("dueDate", "status");

-- CreateIndex
CREATE INDEX "compliance_flags_projectId_status_idx" ON "compliance_flags"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "award_candidates_awardId_subjectId_key" ON "award_candidates"("awardId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_reminders_kind_subjectId_key" ON "evaluation_reminders"("kind", "subjectId");

-- AddForeignKey
ALTER TABLE "project_proposals" ADD CONSTRAINT "project_proposals_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_objectives" ADD CONSTRAINT "project_objectives_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "objective_revisions" ADD CONSTRAINT "objective_revisions_objectiveId_fkey" FOREIGN KEY ("objectiveId") REFERENCES "project_objectives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "excellence_reports" ADD CONSTRAINT "excellence_reports_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "excellence_report_versions" ADD CONSTRAINT "excellence_report_versions_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "excellence_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_files" ADD CONSTRAINT "evidence_files_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impact_measurements" ADD CONSTRAINT "impact_measurements_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impact_measurements" ADD CONSTRAINT "impact_measurements_objectiveId_fkey" FOREIGN KEY ("objectiveId") REFERENCES "project_objectives"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarification_requests" ADD CONSTRAINT "clarification_requests_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_evaluations" ADD CONSTRAINT "project_evaluations_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_evaluations" ADD CONSTRAINT "project_evaluations_frameworkId_fkey" FOREIGN KEY ("frameworkId") REFERENCES "evaluation_frameworks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluator_assignments" ADD CONSTRAINT "evaluator_assignments_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "project_evaluations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "criterion_ratings" ADD CONSTRAINT "criterion_ratings_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "evaluator_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_flags" ADD CONSTRAINT "moderation_flags_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "project_evaluations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_meetings" ADD CONSTRAINT "evaluation_meetings_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "project_evaluations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_verifications" ADD CONSTRAINT "evidence_verifications_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "project_evaluations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "project_evaluations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_frameworkId_fkey" FOREIGN KEY ("frameworkId") REFERENCES "evaluation_frameworks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_commitments" ADD CONSTRAINT "follow_up_commitments_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_flags" ADD CONSTRAINT "compliance_flags_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "award_candidates" ADD CONSTRAINT "award_candidates_awardId_fkey" FOREIGN KEY ("awardId") REFERENCES "award_configs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Ratings are whole numbers from 1 to 10 (null while not rated or pending verification).
ALTER TABLE "criterion_ratings" ADD CONSTRAINT "criterion_ratings_rating_range" CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 10));
ALTER TABLE "moderation_flags" ADD CONSTRAINT "moderation_flags_rating_range" CHECK ("resolvedRating" IS NULL OR ("resolvedRating" >= 1 AND "resolvedRating" <= 10));
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_score_range" CHECK ("finalScore" >= 0 AND "finalScore" <= 100);

-- Approved results and submitted report versions can't be changed silently: only a result's
-- "superseded" marker may be set (when an evaluation is reopened), and nothing can be deleted
-- except together with its project.
CREATE OR REPLACE FUNCTION "zpers_result_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."finalScore" IS DISTINCT FROM OLD."finalScore"
      OR NEW."classification" IS DISTINCT FROM OLD."classification"
      OR NEW."criterionResults"::text IS DISTINCT FROM OLD."criterionResults"::text
      OR NEW."pillarResults"::text IS DISTINCT FROM OLD."pillarResults"::text
      OR NEW."approvedById" IS DISTINCT FROM OLD."approvedById"
      OR NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt"
      OR NEW."frameworkId" IS DISTINCT FROM OLD."frameworkId"
      OR NEW."round" IS DISTINCT FROM OLD."round" THEN
      RAISE EXCEPTION 'Approved evaluation results cannot be changed';
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "evaluation_results_guard" BEFORE UPDATE ON "evaluation_results"
  FOR EACH ROW EXECUTE FUNCTION "zpers_result_guard"();

CREATE OR REPLACE FUNCTION "zpers_version_guard"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Submitted report versions cannot be changed';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "excellence_report_versions_guard" BEFORE UPDATE ON "excellence_report_versions"
  FOR EACH ROW EXECUTE FUNCTION "zpers_version_guard"();

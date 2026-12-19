-- CreateEnum
CREATE TYPE "AttendanceFixStatus" AS ENUM ('ATTENDED', 'LEFT_EARLY', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('DRAFT', 'WAITING_FOR_REVIEW', 'NEEDS_CHANGES', 'APPROVED');

-- CreateEnum
CREATE TYPE "PointsStatus" AS ENUM ('ADDED', 'REVERSED');

-- CreateTable
CREATE TABLE "attendance_fixes" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "AttendanceFixStatus" NOT NULL,
    "minutes" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "fixedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_fixes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_feedback" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "highlighted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_reports" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'DRAFT',
    "plasticKg" DECIMAL(10,2),
    "bags" INTEGER,
    "wasteSentTo" TEXT,
    "spending" JSONB,
    "budgetFileUrl" TEXT,
    "budgetFileName" TEXT,
    "peopleReached" INTEGER,
    "links" JSONB,
    "photoUrls" TEXT[],
    "highlights" TEXT,
    "problems" TEXT,
    "round" INTEGER NOT NULL DEFAULT 0,
    "submittedAt" TIMESTAMP(3),
    "sendBackNote" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_comments" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "section" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "reviewerId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "points_entries" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "minutes" INTEGER NOT NULL,
    "points" DECIMAL(8,2) NOT NULL,
    "status" "PointsStatus" NOT NULL DEFAULT 'ADDED',
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "points_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "attendance_fixes_projectId_userId_key" ON "attendance_fixes"("projectId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "project_feedback_projectId_userId_key" ON "project_feedback"("projectId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "project_reports_projectId_key" ON "project_reports"("projectId");

-- CreateIndex
CREATE INDEX "project_reports_status_idx" ON "project_reports"("status");

-- CreateIndex
CREATE INDEX "report_comments_reportId_round_idx" ON "report_comments"("reportId", "round");

-- CreateIndex
CREATE INDEX "points_entries_userId_addedAt_idx" ON "points_entries"("userId", "addedAt");

-- CreateIndex
CREATE UNIQUE INDEX "points_entries_userId_projectId_key" ON "points_entries"("userId", "projectId");

-- AddForeignKey
ALTER TABLE "attendance_fixes" ADD CONSTRAINT "attendance_fixes_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_feedback" ADD CONSTRAINT "project_feedback_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_feedback" ADD CONSTRAINT "project_feedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_reports" ADD CONSTRAINT "project_reports_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_comments" ADD CONSTRAINT "report_comments_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "project_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "points_entries" ADD CONSTRAINT "points_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "points_entries" ADD CONSTRAINT "points_entries_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;


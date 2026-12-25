-- Old app history: a read-only copy of the previous app's Volunteers, projects and marks, linked to
-- accounts one by one. New tables and empty columns only; no existing row changes.
-- CreateEnum
CREATE TYPE "OldAppLinkMethod" AS ENUM ('AUTO', 'MANUAL');

-- CreateEnum
CREATE TYPE "OldAppRequestStatus" AS ENUM ('WAITING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "bonus_points" ADD COLUMN IF NOT EXISTS "projectDate" DATE,
ADD COLUMN IF NOT EXISTS "projectName" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "volunteerSince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "old_app_volunteers" (
    "id" INTEGER NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT,
    "mobile" TEXT,
    "organisation" TEXT,
    "district" TEXT,
    "registeredAt" TIMESTAMP(3),
    "since" TIMESTAMP(3),
    "erasedAt" TIMESTAMP(3),
    "userId" UUID,
    "linkedAt" TIMESTAMP(3),
    "linkMethod" "OldAppLinkMethod",
    "linkedById" UUID,

    CONSTRAINT "old_app_volunteers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "old_app_projects" (
    "id" INTEGER NOT NULL,
    "name" TEXT,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "place" TEXT,
    "marks" DECIMAL(10,2) NOT NULL DEFAULT 0,

    CONSTRAINT "old_app_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "old_app_entries" (
    "id" UUID NOT NULL,
    "volunteerId" INTEGER NOT NULL,
    "projectId" INTEGER NOT NULL,
    "userId" UUID,
    "happenedAt" TIMESTAMP(3),
    "checkedIn" BOOLEAN NOT NULL,
    "checkedOut" BOOLEAN NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "attendedMarks" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "handMarks" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "marks" DECIMAL(10,2) NOT NULL,
    "points" DECIMAL(10,2) NOT NULL,
    "needsCheck" BOOLEAN NOT NULL DEFAULT false,
    "duplicate" BOOLEAN NOT NULL DEFAULT false,
    "correctedAt" TIMESTAMP(3),
    "correctedById" UUID,
    "correctReason" TEXT,

    CONSTRAINT "old_app_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "old_app_requests" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "volunteerId" INTEGER,
    "suggested" BOOLEAN NOT NULL DEFAULT false,
    "email" TEXT,
    "mobile" TEXT,
    "note" TEXT,
    "status" "OldAppRequestStatus" NOT NULL DEFAULT 'WAITING',
    "reason" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "old_app_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "old_app_volunteers_userId_idx" ON "old_app_volunteers"("userId");

-- CreateIndex
CREATE INDEX "old_app_volunteers_email_idx" ON "old_app_volunteers"("email");

-- CreateIndex
CREATE INDEX "old_app_volunteers_mobile_idx" ON "old_app_volunteers"("mobile");

-- CreateIndex
CREATE INDEX "old_app_entries_userId_idx" ON "old_app_entries"("userId");

-- CreateIndex
CREATE INDEX "old_app_entries_projectId_idx" ON "old_app_entries"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "old_app_entries_volunteerId_projectId_key" ON "old_app_entries"("volunteerId", "projectId");

-- CreateIndex
CREATE INDEX "old_app_requests_userId_status_idx" ON "old_app_requests"("userId", "status");

-- CreateIndex
CREATE INDEX "old_app_requests_status_idx" ON "old_app_requests"("status");

-- AddForeignKey
ALTER TABLE "old_app_volunteers" ADD CONSTRAINT "old_app_volunteers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "old_app_entries" ADD CONSTRAINT "old_app_entries_volunteerId_fkey" FOREIGN KEY ("volunteerId") REFERENCES "old_app_volunteers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "old_app_entries" ADD CONSTRAINT "old_app_entries_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "old_app_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "old_app_entries" ADD CONSTRAINT "old_app_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "old_app_requests" ADD CONSTRAINT "old_app_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


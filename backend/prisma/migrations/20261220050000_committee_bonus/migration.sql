-- CreateEnum
CREATE TYPE "BonusStatus" AS ENUM ('ADDED', 'WAITING_APPROVAL', 'REJECTED');

-- CreateTable
CREATE TABLE "project_roles" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "contactPhone" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_points" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "clubId" UUID NOT NULL,
    "projectId" UUID,
    "points" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "BonusStatus" NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "rejectReason" TEXT,

    CONSTRAINT "bonus_points_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_roles_projectId_idx" ON "project_roles"("projectId");

-- CreateIndex
CREATE INDEX "project_roles_userId_idx" ON "project_roles"("userId");

-- CreateIndex
CREATE INDEX "bonus_points_userId_status_idx" ON "bonus_points"("userId", "status");

-- CreateIndex
CREATE INDEX "bonus_points_clubId_status_idx" ON "bonus_points"("clubId", "status");

-- AddForeignKey
ALTER TABLE "project_roles" ADD CONSTRAINT "project_roles_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_roles" ADD CONSTRAINT "project_roles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_points" ADD CONSTRAINT "bonus_points_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_points" ADD CONSTRAINT "bonus_points_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_points" ADD CONSTRAINT "bonus_points_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;


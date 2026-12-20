-- CreateEnum
CREATE TYPE "VolunteerType" AS ENUM ('UNIVERSITY_STUDENT', 'PROFESSIONAL', 'CORPORATE', 'OTHER');

-- CreateEnum
CREATE TYPE "PartnerStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ContributionType" AS ENUM ('MONEY', 'IN_KIND', 'VENUE', 'MEDIA', 'OTHER');

-- AlterTable
ALTER TABLE "profiles" ADD COLUMN     "companyName" TEXT,
ADD COLUMN     "volunteerType" "VolunteerType";

-- AlterTable
ALTER TABLE "project_partners" ADD COLUMN     "contribution" TEXT,
ADD COLUMN     "contributionType" "ContributionType",
ADD COLUMN     "contributionValue" INTEGER,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdById" UUID,
ADD COLUMN     "partnerId" UUID,
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" UUID,
ADD COLUMN     "status" "PartnerStatus" NOT NULL DEFAULT 'PENDING';

-- Partners added before the registry (free-text names) stay visible.
UPDATE "project_partners" SET "status" = 'APPROVED';

-- CreateTable
CREATE TABLE "partners" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "logoUrl" TEXT,
    "status" "PartnerStatus" NOT NULL DEFAULT 'PENDING',
    "districtId" UUID NOT NULL,
    "clubId" UUID,
    "pendingChanges" JSONB,
    "pendingById" UUID,
    "pendingAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "createdById" UUID NOT NULL,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partners_status_idx" ON "partners"("status");

-- CreateIndex
CREATE INDEX "partners_districtId_status_idx" ON "partners"("districtId", "status");

-- CreateIndex
CREATE INDEX "project_partners_partnerId_idx" ON "project_partners"("partnerId");

-- CreateIndex
CREATE INDEX "project_partners_status_idx" ON "project_partners"("status");

-- AddForeignKey
ALTER TABLE "project_partners" ADD CONSTRAINT "project_partners_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partners" ADD CONSTRAINT "partners_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- CreateEnum
CREATE TYPE "ClubType" AS ENUM ('DISTRICT', 'UNIVERSITY');

-- CreateEnum
CREATE TYPE "ClubStatus" AS ENUM ('ACTIVE', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'REMOVED', 'LEFT', 'CANCELLED');

-- CreateTable
CREATE TABLE "districts" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "about" TEXT,
    "coverUrl" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "districts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clubs" (
    "id" UUID NOT NULL,
    "districtId" UUID NOT NULL,
    "type" "ClubType" NOT NULL,
    "name" TEXT NOT NULL,
    "university" TEXT,
    "about" TEXT,
    "coverUrl" TEXT,
    "logoUrl" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "status" "ClubStatus" NOT NULL DEFAULT 'ACTIVE',
    "deactivatedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "clubs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "club_memberships" (
    "id" UUID NOT NULL,
    "clubId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL,
    "faculty" TEXT,
    "studyYear" INTEGER,
    "universityEmail" TEXT,
    "previousClubId" UUID,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "joinedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "reason" TEXT,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "districts_name_key" ON "districts"("name");

-- CreateIndex
CREATE INDEX "clubs_districtId_type_status_idx" ON "clubs"("districtId", "type", "status");

-- CreateIndex
CREATE INDEX "club_memberships_clubId_status_idx" ON "club_memberships"("clubId", "status");

-- CreateIndex
CREATE INDEX "club_memberships_userId_status_idx" ON "club_memberships"("userId", "status");

-- AddForeignKey
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_memberships_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A volunteer belongs to at most one club at a time (ACTIVE or SUSPENDED),
-- and has at most one open join request (PENDING).
CREATE UNIQUE INDEX "club_memberships_one_current_per_user" ON "club_memberships"("userId") WHERE "status" IN ('ACTIVE', 'SUSPENDED');
CREATE UNIQUE INDEX "club_memberships_one_pending_per_user" ON "club_memberships"("userId") WHERE "status" = 'PENDING';

-- Leaders' phone number for the "My Club" contact sheet.
ALTER TABLE "portal_users" ADD COLUMN "phone" TEXT;

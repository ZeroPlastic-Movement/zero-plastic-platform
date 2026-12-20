-- CreateEnum
CREATE TYPE "PositionKind" AS ENUM ('EXCO', 'BOARD');

-- CreateEnum
CREATE TYPE "PositionStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REMOVED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "blacklistDistrictId" UUID,
ADD COLUMN     "blacklistReason" TEXT,
ADD COLUMN     "blacklistedAt" TIMESTAMP(3),
ADD COLUMN     "blacklistedById" UUID;

-- CreateTable
CREATE TABLE "club_positions" (
    "id" UUID NOT NULL,
    "clubId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "term" INTEGER NOT NULL,
    "kind" "PositionKind" NOT NULL,
    "title" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "status" "PositionStatus" NOT NULL DEFAULT 'ACTIVE',
    "reason" TEXT,
    "appointedById" UUID NOT NULL,
    "updatedById" UUID,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_positions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "club_positions_clubId_term_idx" ON "club_positions"("clubId", "term");

-- CreateIndex
CREATE INDEX "club_positions_userId_idx" ON "club_positions"("userId");

-- AddForeignKey
ALTER TABLE "club_positions" ADD CONSTRAINT "club_positions_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_positions" ADD CONSTRAINT "club_positions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


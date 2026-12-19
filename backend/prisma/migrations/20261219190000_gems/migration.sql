-- CreateEnum
CREATE TYPE "GemClaimStatus" AS ENUM ('WAITING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "GemRejectReason" AS ENUM ('PHOTOS_DONT_SHOW_ACT', 'ALREADY_CLAIMED', 'NOT_KINDNESS', 'OTHER');

-- CreateTable
CREATE TABLE "gem_claims" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "clubId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "happenedOn" DATE NOT NULL,
    "locationName" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "photoUrls" TEXT[],
    "status" "GemClaimStatus" NOT NULL DEFAULT 'WAITING',
    "gems" INTEGER,
    "rejectReason" "GemRejectReason",
    "rejectNote" TEXT,
    "resubmittedFromId" UUID,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gem_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gem_edits" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "oldGems" INTEGER NOT NULL,
    "newGems" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "editedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gem_edits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gem_claims_resubmittedFromId_key" ON "gem_claims"("resubmittedFromId");

-- CreateIndex
CREATE INDEX "gem_claims_clubId_status_createdAt_idx" ON "gem_claims"("clubId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "gem_claims_userId_createdAt_idx" ON "gem_claims"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "gem_edits_claimId_idx" ON "gem_edits"("claimId");

-- AddForeignKey
ALTER TABLE "gem_claims" ADD CONSTRAINT "gem_claims_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gem_claims" ADD CONSTRAINT "gem_claims_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gem_claims" ADD CONSTRAINT "gem_claims_resubmittedFromId_fkey" FOREIGN KEY ("resubmittedFromId") REFERENCES "gem_claims"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gem_edits" ADD CONSTRAINT "gem_edits_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "gem_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;


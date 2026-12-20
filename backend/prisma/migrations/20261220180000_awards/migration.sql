-- CreateEnum
CREATE TYPE "LetterStatus" AS ENUM ('WAITING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "recommendation_letters" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "userId" UUID NOT NULL,
    "clubId" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "addressedTo" TEXT,
    "note" TEXT,
    "status" "LetterStatus" NOT NULL DEFAULT 'WAITING',
    "leaderNote" TEXT,
    "rejectReason" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "signerName" TEXT,
    "signerTitle" TEXT,
    "facts" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendation_letters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "month_nominations" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "nominatorId" UUID NOT NULL,
    "nomineeId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "month_nominations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "month_awards" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "districtId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "note" TEXT,
    "scores" JSONB,
    "approvedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "month_awards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recommendation_letters_clubId_status_idx" ON "recommendation_letters"("clubId", "status");

-- CreateIndex
CREATE INDEX "recommendation_letters_userId_idx" ON "recommendation_letters"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "recommendation_letters_number_key" ON "recommendation_letters"("number");

-- CreateIndex
CREATE INDEX "month_nominations_month_nomineeId_idx" ON "month_nominations"("month", "nomineeId");

-- CreateIndex
CREATE UNIQUE INDEX "month_nominations_month_nominatorId_key" ON "month_nominations"("month", "nominatorId");

-- CreateIndex
CREATE INDEX "month_awards_userId_idx" ON "month_awards"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "month_awards_month_districtId_key" ON "month_awards"("month", "districtId");

-- AddForeignKey
ALTER TABLE "recommendation_letters" ADD CONSTRAINT "recommendation_letters_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendation_letters" ADD CONSTRAINT "recommendation_letters_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "month_nominations" ADD CONSTRAINT "month_nominations_nominatorId_fkey" FOREIGN KEY ("nominatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "month_nominations" ADD CONSTRAINT "month_nominations_nomineeId_fkey" FOREIGN KEY ("nomineeId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "month_awards" ADD CONSTRAINT "month_awards_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "month_awards" ADD CONSTRAINT "month_awards_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


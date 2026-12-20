-- CreateEnum
CREATE TYPE "GemAwardKind" AS ENUM ('INVITE');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "inviteCode" TEXT,
ADD COLUMN     "invitedAt" TIMESTAMP(3),
ADD COLUMN     "invitedById" UUID;

-- CreateTable
CREATE TABLE "gem_awards" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "GemAwardKind" NOT NULL,
    "gems" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "relatedUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gem_awards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gem_awards_userId_createdAt_idx" ON "gem_awards"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "gem_awards_kind_relatedUserId_key" ON "gem_awards"("kind", "relatedUserId");

-- CreateIndex
CREATE UNIQUE INDEX "users_inviteCode_key" ON "users"("inviteCode");

-- AddForeignKey
ALTER TABLE "gem_awards" ADD CONSTRAINT "gem_awards_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


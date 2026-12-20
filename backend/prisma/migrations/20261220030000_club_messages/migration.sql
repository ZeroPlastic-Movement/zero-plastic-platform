-- CreateEnum
CREATE TYPE "MessageAudience" AS ENUM ('ALL', 'GOING');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('SENT', 'WAITING_APPROVAL', 'REJECTED');

-- AlterTable
ALTER TABLE "portal_roles" ADD COLUMN     "isCoordinator" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "club_messages" (
    "id" UUID NOT NULL,
    "clubId" UUID NOT NULL,
    "audience" "MessageAudience" NOT NULL,
    "projectId" UUID,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "push" BOOLEAN NOT NULL DEFAULT false,
    "status" "MessageStatus" NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "sentAt" TIMESTAMP(3),
    "recipients" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "club_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "club_messages_clubId_createdAt_idx" ON "club_messages"("clubId", "createdAt");

-- CreateIndex
CREATE INDEX "club_messages_status_idx" ON "club_messages"("status");

-- AddForeignKey
ALTER TABLE "club_messages" ADD CONSTRAINT "club_messages_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_messages" ADD CONSTRAINT "club_messages_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;


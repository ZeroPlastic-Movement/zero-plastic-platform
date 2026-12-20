-- CreateEnum
CREATE TYPE "FounderMessageKind" AS ENUM ('COMPLAINT', 'SUGGESTION');

-- CreateEnum
CREATE TYPE "FounderMessageStatus" AS ENUM ('NEW', 'READ', 'CLOSED');

-- CreateTable
CREATE TABLE "founder_messages" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "FounderMessageKind" NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "FounderMessageStatus" NOT NULL DEFAULT 'NEW',
    "founderNote" TEXT,
    "readAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "founder_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "founder_messages_status_createdAt_idx" ON "founder_messages"("status", "createdAt");

-- CreateIndex
CREATE INDEX "founder_messages_userId_createdAt_idx" ON "founder_messages"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "founder_messages" ADD CONSTRAINT "founder_messages_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Joining two accounts of one person, and a note on how someone was checked before an old record was linked (founder, 29 Dec 2026).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mergedIntoId" UUID;
CREATE INDEX IF NOT EXISTS "users_mergedIntoId_idx" ON "users"("mergedIntoId");

ALTER TABLE "old_app_volunteers" ADD COLUMN IF NOT EXISTS "linkNote" TEXT;

CREATE TABLE IF NOT EXISTS "account_merges" (
  "id" UUID NOT NULL,
  "keptUserId" UUID NOT NULL,
  "mergedUserId" UUID NOT NULL,
  "note" TEXT NOT NULL,
  "mergedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "changes" JSONB NOT NULL,
  "undoneAt" TIMESTAMP(3),
  "undoneById" UUID,
  "undoReason" TEXT,
  CONSTRAINT "account_merges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "account_merges_keptUserId_fkey" FOREIGN KEY ("keptUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "account_merges_mergedUserId_fkey" FOREIGN KEY ("mergedUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "account_merges_keptUserId_idx" ON "account_merges"("keptUserId");
CREATE INDEX IF NOT EXISTS "account_merges_mergedUserId_idx" ON "account_merges"("mergedUserId");

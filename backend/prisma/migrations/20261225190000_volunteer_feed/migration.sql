-- Volunteer Feed: who shows in it, one-tap thanks, and blocks. Only adds; nothing existing changes.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "feedShow" BOOLEAN;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "feedHiddenAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "feedHiddenReason" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "feedHiddenById" UUID;

DO $$ BEGIN
  CREATE TYPE "FeedThanksKind" AS ENUM ('THANKS', 'WELL_DONE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "feed_thanks" (
    "id" UUID NOT NULL,
    "fromId" UUID NOT NULL,
    "toId" UUID NOT NULL,
    "kind" "FeedThanksKind" NOT NULL,
    "about" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feed_thanks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "feed_thanks_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "feed_thanks_toId_fkey" FOREIGN KEY ("toId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "feed_thanks_fromId_toId_about_key" ON "feed_thanks"("fromId", "toId", "about");
CREATE INDEX IF NOT EXISTS "feed_thanks_toId_createdAt_idx" ON "feed_thanks"("toId", "createdAt");

CREATE TABLE IF NOT EXISTS "feed_blocks" (
    "id" UUID NOT NULL,
    "blockerId" UUID NOT NULL,
    "blockedId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feed_blocks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "feed_blocks_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "feed_blocks_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "feed_blocks_blockerId_blockedId_key" ON "feed_blocks"("blockerId", "blockedId");
CREATE INDEX IF NOT EXISTS "feed_blocks_blockedId_idx" ON "feed_blocks"("blockedId");

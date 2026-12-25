-- Old app projects that don't count (tests, too few people), and a person's say over the rule.
ALTER TABLE "old_app_projects"
  ADD COLUMN IF NOT EXISTS "people" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "bothPeople" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "leftOut" TEXT,
  ADD COLUMN IF NOT EXISTS "decidedCounted" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "decidedReason" TEXT,
  ADD COLUMN IF NOT EXISTS "decidedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "decidedById" UUID;

ALTER TABLE "old_app_entries" ADD COLUMN IF NOT EXISTS "excluded" BOOLEAN NOT NULL DEFAULT false;

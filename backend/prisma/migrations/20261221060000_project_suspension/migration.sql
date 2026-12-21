-- Project suspension (Nish approved 21 Dec 2026): a District Director or above suspends a fake or
-- unethical project. It is kept, shown in red, and the points it gave are reversed.
ALTER TYPE "ProjectStatus" ADD VALUE IF NOT EXISTS 'SUSPENDED';
ALTER TYPE "BonusStatus" ADD VALUE IF NOT EXISTS 'REVERSED';

ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "suspendedById" UUID;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "suspendReason" TEXT;

ALTER TABLE "bonus_points" ADD COLUMN IF NOT EXISTS "reversedFrom" "BonusStatus";

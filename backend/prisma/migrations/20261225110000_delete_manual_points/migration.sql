-- The super admin can delete manual points that were added by mistake. The row is kept as DELETED.
ALTER TYPE "BonusStatus" ADD VALUE IF NOT EXISTS 'DELETED';

ALTER TABLE "bonus_points" ADD COLUMN IF NOT EXISTS "deletedById" UUID;
ALTER TABLE "bonus_points" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "bonus_points" ADD COLUMN IF NOT EXISTS "deleteReason" TEXT;

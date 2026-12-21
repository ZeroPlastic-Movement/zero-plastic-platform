-- Trail projects (Nish approved 21 Dec 2026): check in at the start, check out at a different finish point.
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "separateCheckOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "checkOutLocationName" TEXT;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "checkOutLatitude" DECIMAL(9,6);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "checkOutLongitude" DECIMAL(9,6);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "checkOutRadiusM" INTEGER;

ALTER TABLE "attendances" ADD COLUMN IF NOT EXISTS "checkOutLat" DECIMAL(9,6);
ALTER TABLE "attendances" ADD COLUMN IF NOT EXISTS "checkOutLng" DECIMAL(9,6);
ALTER TABLE "attendances" ADD COLUMN IF NOT EXISTS "checkOutDistanceM" INTEGER;

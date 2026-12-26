-- The super admin sorts clubs into active (performing) and pending (open to join, not performing yet).
-- Every club starts pending; the super admin marks the active ones in the portal.
ALTER TABLE "clubs" ADD COLUMN IF NOT EXISTS "performing" BOOLEAN NOT NULL DEFAULT false;

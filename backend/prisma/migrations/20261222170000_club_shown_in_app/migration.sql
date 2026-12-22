-- University clubs can be hidden from the Volunteer app's club list (super admin only).
-- Everything starts shown, so nothing changes until the super admin hides a club.
ALTER TABLE "clubs" ADD COLUMN IF NOT EXISTS "shownInApp" BOOLEAN NOT NULL DEFAULT true;

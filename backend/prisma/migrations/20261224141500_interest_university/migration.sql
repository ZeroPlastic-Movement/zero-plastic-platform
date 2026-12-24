-- A Volunteer who isn't a student (e.g. a lecturer) can choose a university club they are interested in.
-- Optional and separate from their club: it is not a membership. Everyone starts without one.
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "interestClubId" UUID;
CREATE INDEX IF NOT EXISTS "profiles_interestClubId_idx" ON "profiles"("interestClubId");
DO $$ BEGIN
  ALTER TABLE "profiles" ADD CONSTRAINT "profiles_interestClubId_fkey"
    FOREIGN KEY ("interestClubId") REFERENCES "clubs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

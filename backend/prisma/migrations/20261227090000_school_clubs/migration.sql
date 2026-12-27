-- School clubs, school students, independent Volunteers, and schools suggested at sign-up.
ALTER TYPE "ClubType" ADD VALUE IF NOT EXISTS 'SCHOOL';
ALTER TYPE "VolunteerType" ADD VALUE IF NOT EXISTS 'SCHOOL_STUDENT' BEFORE 'UNIVERSITY_STUDENT';

DO $$ BEGIN
  CREATE TYPE "SchoolSuggestionStatus" AS ENUM ('WAITING', 'ADDED', 'DISMISSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "school_suggestions" (
  "id" UUID NOT NULL,
  "districtId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "nameKey" TEXT NOT NULL,
  "status" "SchoolSuggestionStatus" NOT NULL DEFAULT 'WAITING',
  "clubId" UUID,
  "decidedById" UUID,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "school_suggestions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "school_suggestions_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "school_suggestions_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "school_suggestions_status_districtId_idx" ON "school_suggestions"("status", "districtId");
-- One waiting suggestion per school and district.
CREATE UNIQUE INDEX IF NOT EXISTS "school_suggestions_waiting_key" ON "school_suggestions"("districtId", "nameKey") WHERE "status" = 'WAITING';

ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "independentAt" TIMESTAMP(3);
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "schoolSuggestionId" UUID;
CREATE INDEX IF NOT EXISTS "profiles_schoolSuggestionId_idx" ON "profiles"("schoolSuggestionId");
DO $$ BEGIN
  ALTER TABLE "profiles" ADD CONSTRAINT "profiles_schoolSuggestionId_fkey"
    FOREIGN KEY ("schoolSuggestionId") REFERENCES "school_suggestions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

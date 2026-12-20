-- CreateEnum
CREATE TYPE "GemActivityKind" AS ENUM ('CLAIM', 'AUTO');

-- AlterEnum
ALTER TYPE "GemAwardKind" ADD VALUE 'ACTIVITY';

-- AlterTable
ALTER TABLE "gem_awards" ADD COLUMN     "activityId" UUID;

-- AlterTable
ALTER TABLE "gem_claims" ADD COLUMN     "activityId" UUID;

-- CreateTable
CREATE TABLE "gem_activities" (
    "id" UUID NOT NULL,
    "key" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "gems" INTEGER NOT NULL,
    "kind" "GemActivityKind" NOT NULL DEFAULT 'CLAIM',
    "compulsory" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gem_activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gem_activities_key_key" ON "gem_activities"("key");

-- CreateIndex
CREATE UNIQUE INDEX "gem_awards_userId_activityId_key" ON "gem_awards"("userId", "activityId");

-- AddForeignKey
ALTER TABLE "gem_claims" ADD CONSTRAINT "gem_claims_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "gem_activities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gem_awards" ADD CONSTRAINT "gem_awards_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "gem_activities"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- The starting gem table (Nish, 20 Dec 2026). The super admin can change values, add and remove
-- activities in the portal. "One verified volunteering hour" is not a gem activity: hours give
-- volunteer points. Re-running is safe (keys and names are checked).
INSERT INTO "gem_activities" ("id", "key", "name", "description", "gems", "kind", "compulsory", "sortOrder", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || v.name)::uuid, v.key, v.name, v.description, v.gems, v.kind::"GemActivityKind", false, v.sort, CURRENT_TIMESTAMP
FROM (VALUES
  ('PROFILE_COMPLETE', 'Complete volunteer profile', 'Name, birthday, phone, photo and at least one skill. Given automatically.', 10, 'AUTO', 1),
  (NULL, 'Complete orientation', 'Finish the Zero Plastic Movement orientation.', 25, 'CLAIM', 2),
  (NULL, 'Complete a training course', 'Finish a training course and show the certificate.', 30, 'CLAIM', 3),
  (NULL, 'Organise an approved event', 'Organise an event outside a chapter project, with photos.', 100, 'CLAIM', 4),
  (NULL, 'Conduct an awareness programme', 'Run a talk or session about plastic pollution.', 75, 'CLAIM', 5),
  (NULL, 'Submit a verified pollution report', 'Report a plastic pollution spot with photos and the place.', 15, 'CLAIM', 6),
  ('REFERRAL', 'Recruit a volunteer who completes an event', 'A friend you invited finishes their first verified activity. Given automatically.', 25, 'AUTO', 7),
  (NULL, 'Complete a monthly challenge', 'Finish this month''s challenge.', 50, 'CLAIM', 8),
  (NULL, 'Mentor a new volunteer', 'Help a new Volunteer through their first weeks.', 50, 'CLAIM', 9),
  ('OTHER', 'Other act of kindness', 'Any other good deed for the environment. The leader gives up to this many gems.', 5, 'CLAIM', 10)
) AS v(key, name, description, gems, kind, sort)
WHERE NOT EXISTS (SELECT 1 FROM "gem_activities" a WHERE a."name" = v.name OR (v.key IS NOT NULL AND a."key" = v.key));

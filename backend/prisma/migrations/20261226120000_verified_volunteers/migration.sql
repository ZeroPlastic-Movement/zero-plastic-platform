-- Verified Volunteers (founder, 26 Dec 2026). Rules: docs/DECISIONS.md "Verified Volunteers".
CREATE TYPE "VolunteerVerifyMethod" AS ENUM ('PAST_MARKS', 'CHECK_INS');
ALTER TABLE "users"
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "verifiedMethod" "VolunteerVerifyMethod",
  ADD COLUMN "verifiedNote" TEXT;
CREATE INDEX "users_verifiedAt_idx" ON "users"("verifiedAt");

-- One time: everyone who already has 100 marks or more and checked in at least once, old app records included.
-- To undo: UPDATE "users" SET "verifiedAt" = NULL, "verifiedMethod" = NULL, "verifiedNote" = NULL WHERE "verifiedMethod" = 'PAST_MARKS';
WITH marks AS (
  SELECT "userId", SUM("points") AS total FROM (
    SELECT "userId", "points"::numeric FROM "points_entries" WHERE "status" = 'ADDED'
    UNION ALL SELECT "userId", "points"::numeric FROM "bonus_points" WHERE "status" = 'ADDED'
    UNION ALL SELECT "userId", "points"::numeric FROM "old_app_entries" WHERE "userId" IS NOT NULL AND NOT "duplicate" AND NOT "excluded"
  ) x GROUP BY "userId"
), came AS (
  SELECT a."userId" FROM "attendances" a
  JOIN "projects" p ON p."id" = a."projectId" AND p."format" = 'IN_PERSON' AND p."status" = 'APPROVED'
  WHERE NOT EXISTS (SELECT 1 FROM "attendance_fixes" f WHERE f."projectId" = a."projectId" AND f."userId" = a."userId" AND f."status" = 'NO_SHOW')
  UNION
  SELECT "userId" FROM "old_app_entries" WHERE "userId" IS NOT NULL AND NOT "excluded" AND ("checkedIn" OR "checkedOut")
)
UPDATE "users" u SET
  "verifiedAt" = CURRENT_TIMESTAMP,
  "verifiedMethod" = 'PAST_MARKS',
  "verifiedNote" = 'Verified from past records on 26 Dec 2026: ' || trim(to_char(floor(m.total), 'FM999,999,999')) || ' marks and at least one project check-in.'
FROM marks m
WHERE m."userId" = u."id" AND m.total >= 100 AND u."deletedAt" IS NULL AND u."id" IN (SELECT "userId" FROM came);

-- Everyone else who has already checked in at 3 projects.
UPDATE "users" u SET "verifiedAt" = CURRENT_TIMESTAMP, "verifiedMethod" = 'CHECK_INS', "verifiedNote" = 'Checked in at 3 projects.'
WHERE u."verifiedAt" IS NULL AND u."deletedAt" IS NULL AND (
  SELECT COUNT(*) FROM "attendances" a
  JOIN "projects" p ON p."id" = a."projectId" AND p."format" = 'IN_PERSON' AND p."status" = 'APPROVED'
  WHERE a."userId" = u."id"
    AND NOT EXISTS (SELECT 1 FROM "attendance_fixes" f WHERE f."projectId" = a."projectId" AND f."userId" = a."userId" AND f."status" = 'NO_SHOW')
) >= 3;

-- Volunteer numbers in the order people joined the movement (29 Dec 2026).
-- Old app records and accounts share one sequence, so a number is never given twice.
CREATE SEQUENCE IF NOT EXISTS "volunteer_number_seq" AS integer;
ALTER TABLE "old_app_volunteers" ADD COLUMN IF NOT EXISTS "volunteerNumber" INTEGER;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "volunteerNumber" INTEGER;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ownNumber" INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS "old_app_volunteers_volunteerNumber_key" ON "old_app_volunteers"("volunteerNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "users_volunteerNumber_key" ON "users"("volunteerNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "users_ownNumber_key" ON "users"("ownNumber");

-- Everyone so far, earliest first: each old record by its first date, and each account without
-- a numbered old record by its sign-up (or an earlier account of theirs). Office, demo and unfinished accounts get none.
CREATE TEMP TABLE "_numbers" AS
SELECT "oldId", "userId", (row_number() OVER (ORDER BY "joined" NULLS LAST, "oldId" NULLS LAST, "userId"))::int AS n
FROM (
  SELECT v."id" AS "oldId", NULL::uuid AS "userId", v."since" AS "joined"
  FROM "old_app_volunteers" v
  WHERE v."erasedAt" IS NULL AND (v."firstName" || ' ' || v."lastName") !~* '\m(admin|demo|test)\M'
  UNION ALL
  SELECT NULL, u."id", LEAST(u."createdAt", u."volunteerSince")
  FROM "users" u
  WHERE u."deletedAt" IS NULL AND u."detailsCompletedAt" IS NOT NULL
    AND COALESCE(u."email", '') NOT LIKE '%.demo@example.org'
    AND NOT EXISTS (
      SELECT 1 FROM "old_app_volunteers" v
      WHERE v."userId" = u."id" AND v."erasedAt" IS NULL AND (v."firstName" || ' ' || v."lastName") !~* '\m(admin|demo|test)\M'
    )
) people;

UPDATE "old_app_volunteers" v SET "volunteerNumber" = x.n FROM "_numbers" x WHERE x."oldId" = v."id";
UPDATE "users" u SET "volunteerNumber" = x.n, "ownNumber" = x.n FROM "_numbers" x WHERE x."userId" = u."id";
-- Accounts with old records have the earliest of them.
UPDATE "users" u SET "volunteerNumber" = x.n
FROM (SELECT "userId", MIN("volunteerNumber") AS n FROM "old_app_volunteers" WHERE "userId" IS NOT NULL AND "volunteerNumber" IS NOT NULL GROUP BY "userId") x
WHERE x."userId" = u."id" AND u."deletedAt" IS NULL AND COALESCE(u."email", '') NOT LIKE '%.demo@example.org';
SELECT setval('"volunteer_number_seq"', GREATEST(1, (SELECT COALESCE(MAX(n), 0) FROM "_numbers")), EXISTS (SELECT 1 FROM "_numbers"));
DROP TABLE "_numbers";

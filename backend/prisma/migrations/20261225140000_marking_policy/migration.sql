-- New marks scheme (founder, 25 Dec 2026): projects created from 25 December 2026, Sri Lanka time, give
-- 1 mark a minute plus contribution marks for the organizing committee. Everything earlier keeps its rules.
-- No points, manual points, old app marks or certificates are touched: the check at the end stops the
-- migration if any Volunteer's total would differ.

-- Nobody can add or change marks while the check runs.
LOCK TABLE "points_entries", "bonus_points", "old_app_entries", "certificates" IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE "_marks_before" AS
SELECT "userId"::text AS who, 'project' AS src, SUM("points")::numeric AS total, COUNT(*) AS n FROM "points_entries" GROUP BY "userId", "status"
UNION ALL SELECT "userId"::text, 'manual', SUM("points")::numeric, COUNT(*) FROM "bonus_points" GROUP BY "userId", "status"
UNION ALL SELECT "volunteerId"::text, 'old app', SUM("points")::numeric, COUNT(*) FROM "old_app_entries" GROUP BY "volunteerId", "userId", "excluded", "duplicate"
UNION ALL SELECT "userId"::text, 'certificate', "number"::numeric, 1 FROM "certificates";

ALTER TABLE "projects" ADD COLUMN "markingPolicy" INTEGER NOT NULL DEFAULT 1;
-- createdAt is UTC: midnight on 25 December in Sri Lanka is 18:30 the day before.
-- A project whose points were already given keeps them, and its rules.
UPDATE "projects" p SET "markingPolicy" = 2
WHERE p."createdAt" >= TIMESTAMP '2026-12-24 18:30:00'
  AND NOT EXISTS (SELECT 1 FROM "points_entries" e WHERE e."projectId" = p."id")
  AND NOT EXISTS (SELECT 1 FROM "project_reports" r WHERE r."projectId" = p."id" AND r."status" = 'APPROVED');
ALTER TABLE "projects" ALTER COLUMN "markingPolicy" SET DEFAULT 2;

CREATE FUNCTION "marking_policy_guard"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'The marks rules of a project cannot be changed';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "projects_marking_policy_guard" BEFORE UPDATE OF "markingPolicy" ON "projects"
  FOR EACH ROW WHEN (NEW."markingPolicy" IS DISTINCT FROM OLD."markingPolicy") EXECUTE FUNCTION "marking_policy_guard"();

ALTER TABLE "points_entries" ADD COLUMN "participation" DECIMAL(8,2), ADD COLUMN "contribution" DECIMAL(8,2);
ALTER TABLE "points_entries" ADD CONSTRAINT "points_entries_parts_check"
  CHECK ("participation" IS NULL AND "contribution" IS NULL OR "points" = "participation" + "contribution");

CREATE TABLE "project_marks" (
    "projectId" UUID NOT NULL,
    "stars" INTEGER CHECK ("stars" BETWEEN 1 AND 5),
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" UUID,
    "updatedById" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_marks_pkey" PRIMARY KEY ("projectId")
);
CREATE TABLE "committee_ratings" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "rating" INTEGER NOT NULL CHECK ("rating" BETWEEN 1 AND 5),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "committee_ratings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "committee_ratings_projectId_userId_key" ON "committee_ratings"("projectId", "userId");
CREATE INDEX "committee_ratings_userId_idx" ON "committee_ratings"("userId");

CREATE TYPE "MarkTransactionKind" AS ENUM ('PARTICIPATION', 'CONTRIBUTION', 'CORRECTION', 'REVERSAL', 'RESTORE');
CREATE TABLE "mark_transactions" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "MarkTransactionKind" NOT NULL,
    "points" DECIMAL(8,2) NOT NULL,
    "minutes" INTEGER,
    "stars" INTEGER,
    "rating" INTEGER,
    "reason" TEXT,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mark_transactions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "mark_transactions_projectId_createdAt_idx" ON "mark_transactions"("projectId", "createdAt");
CREATE INDEX "mark_transactions_userId_idx" ON "mark_transactions"("userId");
-- Marks for a project can be given once.
CREATE UNIQUE INDEX "mark_transactions_once" ON "mark_transactions"("projectId", "userId", "kind") WHERE "kind" IN ('PARTICIPATION', 'CONTRIBUTION');

CREATE FUNCTION "mark_transactions_guard"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Marks records cannot be changed. Add a correction instead';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "mark_transactions_guard" BEFORE UPDATE ON "mark_transactions"
  FOR EACH ROW EXECUTE FUNCTION "mark_transactions_guard"();

ALTER TABLE "project_marks" ADD CONSTRAINT "project_marks_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "committee_ratings" ADD CONSTRAINT "committee_ratings_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "committee_ratings" ADD CONSTRAINT "committee_ratings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mark_transactions" ADD CONSTRAINT "mark_transactions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mark_transactions" ADD CONSTRAINT "mark_transactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
DECLARE changed INTEGER;
BEGIN
  SELECT COUNT(*) INTO changed FROM (
    (SELECT * FROM "_marks_before" EXCEPT ALL SELECT * FROM (
      SELECT "userId"::text AS who, 'project' AS src, SUM("points")::numeric AS total, COUNT(*) AS n FROM "points_entries" GROUP BY "userId", "status"
      UNION ALL SELECT "userId"::text, 'manual', SUM("points")::numeric, COUNT(*) FROM "bonus_points" GROUP BY "userId", "status"
      UNION ALL SELECT "volunteerId"::text, 'old app', SUM("points")::numeric, COUNT(*) FROM "old_app_entries" GROUP BY "volunteerId", "userId", "excluded", "duplicate"
      UNION ALL SELECT "userId"::text, 'certificate', "number"::numeric, 1 FROM "certificates") a)
  ) d;
  IF changed > 0 THEN RAISE EXCEPTION 'Marks check failed: % totals changed', changed; END IF;
END $$;
DROP TABLE "_marks_before";

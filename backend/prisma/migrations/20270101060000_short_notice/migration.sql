-- Projects can be sent less than 7 days before the event (1 Jan 2027). Each one sent late loses marks
-- from its Project Excellence score. The amount is kept on the project, so changing it later
-- doesn't change projects already sent.
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "shortNoticeMarks" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "inTimeStartAt" TIMESTAMP(3);
ALTER TABLE "evaluation_results" ADD COLUMN IF NOT EXISTS "shortNoticeMarks" INTEGER NOT NULL DEFAULT 0;

-- Everything sent so far was sent in time: sending it again for the same date costs nothing.
UPDATE "projects" SET "inTimeStartAt" = "startAt" WHERE "submittedAt" IS NOT NULL AND "inTimeStartAt" IS NULL;

-- The deduction is part of an approved result, so it can't change either.
CREATE OR REPLACE FUNCTION "zpers_result_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."finalScore" IS DISTINCT FROM OLD."finalScore"
      OR NEW."shortNoticeMarks" IS DISTINCT FROM OLD."shortNoticeMarks"
      OR NEW."classification" IS DISTINCT FROM OLD."classification"
      OR NEW."criterionResults"::text IS DISTINCT FROM OLD."criterionResults"::text
      OR NEW."pillarResults"::text IS DISTINCT FROM OLD."pillarResults"::text
      OR NEW."approvedById" IS DISTINCT FROM OLD."approvedById"
      OR NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt"
      OR NEW."frameworkId" IS DISTINCT FROM OLD."frameworkId"
      OR NEW."round" IS DISTINCT FROM OLD."round" THEN
      RAISE EXCEPTION 'Approved evaluation results cannot be changed';
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Verified student profiles for university chapters (Nish, 21 Dec 2026).
-- Joining a university chapter no longer waits for leaders; certificates and
-- recommendation letters need a verified student profile instead.
-- Written to be safe to re-run: the first live run (21 Dec 08:26 UTC) stopped part-way on a
-- waiting switch request, and the container marks it rolled back before applying it again.

DO $$ BEGIN
  CREATE TYPE "StudentVerifyStatus" AS ENUM ('NOT_VERIFIED', 'WAITING', 'VERIFIED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "StudentVerifyMethod" AS ENUM ('UNIVERSITY_EMAIL', 'STUDENT_ID');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "clubs" ADD COLUMN IF NOT EXISTS "emailDomains" TEXT[];

ALTER TABLE "club_memberships"
  ADD COLUMN IF NOT EXISTS "verifyStatus" "StudentVerifyStatus" NOT NULL DEFAULT 'NOT_VERIFIED',
  ADD COLUMN IF NOT EXISTS "verifyMethod" "StudentVerifyMethod",
  ADD COLUMN IF NOT EXISTS "studentId" TEXT,
  ADD COLUMN IF NOT EXISTS "verifyAskedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verifiedById" UUID,
  ADD COLUMN IF NOT EXISTS "verifyReason" TEXT;

CREATE INDEX IF NOT EXISTS "club_memberships_clubId_verifyStatus_idx" ON "club_memberships"("clubId", "verifyStatus");

CREATE TABLE IF NOT EXISTS "student_email_codes" (
    "id" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "student_email_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "student_email_codes_membershipId_createdAt_idx" ON "student_email_codes"("membershipId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "student_email_codes" ADD CONSTRAINT "student_email_codes_membershipId_fkey"
    FOREIGN KEY ("membershipId") REFERENCES "club_memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Waiting requests from Volunteers who already have a club were switch requests. Club changes
-- are now made only in the portal (Nish, 21 Dec 2026), so close them; the Volunteer stays put.
UPDATE "club_memberships" p
   SET "status" = 'CANCELLED', "endedAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
 WHERE p."status" = 'PENDING'
   AND EXISTS (SELECT 1 FROM "club_memberships" c
                WHERE c."userId" = p."userId" AND c."status" IN ('ACTIVE', 'SUSPENDED'));

-- Other join requests still waiting become members straight away (no approval step any more).
UPDATE "club_memberships"
   SET "status" = 'ACTIVE', "joinedAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
 WHERE "status" = 'PENDING';

-- University email domains. Leaders' District Director can add or change them in the portal.
UPDATE "clubs" c SET "emailDomains" = d.domains
  FROM (VALUES
    ('University of Colombo', ARRAY['cmb.ac.lk']),
    ('Eastern University, Sri Lanka', ARRAY['esn.ac.lk']),
    ('University of Jaffna', ARRAY['jfn.ac.lk']),
    ('University of Kelaniya', ARRAY['kln.ac.lk']),
    ('University of Moratuwa', ARRAY['uom.lk', 'mrt.ac.lk']),
    ('The Open University of Sri Lanka', ARRAY['ou.ac.lk']),
    ('University of Peradeniya', ARRAY['pdn.ac.lk']),
    ('Rajarata University of Sri Lanka', ARRAY['rjt.ac.lk']),
    ('University of Ruhuna', ARRAY['ruh.ac.lk']),
    ('Sabaragamuwa University of Sri Lanka', ARRAY['sab.ac.lk']),
    ('South Eastern University of Sri Lanka', ARRAY['seu.ac.lk']),
    ('University of Sri Jayewardenepura', ARRAY['sjp.ac.lk']),
    ('Uva Wellassa University', ARRAY['uwu.ac.lk']),
    ('University of the Visual and Performing Arts', ARRAY['vpa.ac.lk']),
    ('Wayamba University of Sri Lanka', ARRAY['wyb.ac.lk']),
    ('Gampaha Wickramarachchi University of Indigenous Medicine', ARRAY['gwu.ac.lk']),
    ('University of Vavuniya', ARRAY['vau.ac.lk']),
    ('Buddhasravaka Bhiksu University', ARRAY['bbu.ac.lk']),
    ('Buddhist and Pali University of Sri Lanka', ARRAY['bpu.ac.lk']),
    ('General Sir John Kotelawala Defence University', ARRAY['kdu.ac.lk']),
    ('Ocean University of Sri Lanka', ARRAY['ocu.ac.lk']),
    ('University of Vocational Technology', ARRAY['uovt.ac.lk']),
    ('Sri Lanka Institute of Information Technology (SLIIT)', ARRAY['sliit.lk']),
    ('NSBM Green University', ARRAY['nsbm.ac.lk']),
    ('National Institute of Business Management', ARRAY['nibm.lk']),
    ('KAATSU International University', ARRAY['kiu.ac.lk']),
    ('Horizon Campus', ARRAY['horizoncampus.edu.lk']),
    ('Saegis Campus', ARRAY['saegis.ac.lk']),
    ('CINEC Campus', ARRAY['cinec.edu']),
    ('SLTC Research University', ARRAY['sltc.ac.lk']),
    ('International College of Business and Technology (ICBT)', ARRAY['icbt.lk'])
  ) AS d(university, domains)
 WHERE c."type" = 'UNIVERSITY' AND c."university" = d.university;

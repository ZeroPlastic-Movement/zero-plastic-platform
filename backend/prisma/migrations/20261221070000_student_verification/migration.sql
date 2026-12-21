-- Verified student profiles for university chapters (Nish, 21 Dec 2026).
-- Joining a university chapter no longer waits for leaders; certificates and
-- recommendation letters need a verified student profile instead.

CREATE TYPE "StudentVerifyStatus" AS ENUM ('NOT_VERIFIED', 'WAITING', 'VERIFIED', 'REJECTED');
CREATE TYPE "StudentVerifyMethod" AS ENUM ('UNIVERSITY_EMAIL', 'STUDENT_ID');

ALTER TABLE "clubs" ADD COLUMN "emailDomains" TEXT[];

ALTER TABLE "club_memberships"
  ADD COLUMN "verifyStatus" "StudentVerifyStatus" NOT NULL DEFAULT 'NOT_VERIFIED',
  ADD COLUMN "verifyMethod" "StudentVerifyMethod",
  ADD COLUMN "studentId" TEXT,
  ADD COLUMN "verifyAskedAt" TIMESTAMP(3),
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "verifiedById" UUID,
  ADD COLUMN "verifyReason" TEXT;

CREATE INDEX "club_memberships_clubId_verifyStatus_idx" ON "club_memberships"("clubId", "verifyStatus");

CREATE TABLE "student_email_codes" (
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
CREATE INDEX "student_email_codes_membershipId_createdAt_idx" ON "student_email_codes"("membershipId", "createdAt");
ALTER TABLE "student_email_codes" ADD CONSTRAINT "student_email_codes_membershipId_fkey"
  FOREIGN KEY ("membershipId") REFERENCES "club_memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Join requests still waiting become members straight away (no approval step any more).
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

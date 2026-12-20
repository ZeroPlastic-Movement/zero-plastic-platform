-- CreateEnum
CREATE TYPE "VolunteerAgain" AS ENUM ('YES', 'MAYBE', 'NO');

-- AlterTable
ALTER TABLE "project_feedback" ADD COLUMN     "leadership" INTEGER,
ADD COLUMN     "organisation" INTEGER,
ADD COLUMN     "safety" INTEGER,
ADD COLUMN     "volunteerAgain" "VolunteerAgain";


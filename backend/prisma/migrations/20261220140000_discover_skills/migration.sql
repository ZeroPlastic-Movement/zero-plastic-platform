-- AlterTable
ALTER TABLE "profiles" ADD COLUMN     "interests" TEXT[],
ADD COLUMN     "skills" TEXT[];

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "causes" TEXT[],
ADD COLUMN     "familyFriendly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "maxVolunteers" INTEGER,
ADD COLUMN     "rsvpQuestion" TEXT,
ADD COLUMN     "skillsNeeded" TEXT[],
ADD COLUMN     "transportNote" TEXT,
ADD COLUMN     "transportProvided" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "rsvps" ADD COLUMN     "answers" JSONB;


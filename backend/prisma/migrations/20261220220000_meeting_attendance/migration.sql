-- CreateEnum
CREATE TYPE "MeetingType" AS ENUM ('EXCO', 'COORDINATORS');

-- CreateEnum
CREATE TYPE "MeetingStatus" AS ENUM ('PRESENT', 'REPRESENTED', 'ABSENT', 'EXCUSED');

-- CreateTable
CREATE TABLE "meetings" (
    "id" UUID NOT NULL,
    "districtId" UUID NOT NULL,
    "type" "MeetingType" NOT NULL,
    "date" DATE NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meetings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_records" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "clubId" UUID,
    "portalUserId" UUID,
    "status" "MeetingStatus" NOT NULL,
    "representativeUserId" UUID,
    "note" TEXT,
    "firstRecordedById" UUID NOT NULL,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_attendees" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "clubId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "positionTitle" TEXT,
    "isPresident" BOOLEAN NOT NULL DEFAULT false,
    "present" BOOLEAN NOT NULL,
    "isRepresentative" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "meeting_attendees_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "meetings_districtId_type_date_key" ON "meetings"("districtId", "type", "date");

-- CreateIndex
CREATE INDEX "meeting_records_clubId_idx" ON "meeting_records"("clubId");

-- CreateIndex
CREATE INDEX "meeting_records_portalUserId_idx" ON "meeting_records"("portalUserId");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_records_meetingId_clubId_key" ON "meeting_records"("meetingId", "clubId");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_records_meetingId_portalUserId_key" ON "meeting_records"("meetingId", "portalUserId");

-- CreateIndex
CREATE INDEX "meeting_attendees_userId_idx" ON "meeting_attendees"("userId");

-- CreateIndex
CREATE INDEX "meeting_attendees_clubId_idx" ON "meeting_attendees"("clubId");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_attendees_meetingId_clubId_userId_key" ON "meeting_attendees"("meetingId", "clubId", "userId");

-- AddForeignKey
ALTER TABLE "meeting_records" ADD CONSTRAINT "meeting_records_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_attendees" ADD CONSTRAINT "meeting_attendees_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;


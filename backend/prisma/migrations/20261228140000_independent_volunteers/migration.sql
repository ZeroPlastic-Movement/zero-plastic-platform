-- Volunteers without a club, looked after by the head office: suspension and messages.
ALTER TABLE "profiles" ADD COLUMN "noClubSuspendedAt" TIMESTAMP(3);
ALTER TABLE "profiles" ADD COLUMN "noClubSuspendReason" TEXT;
ALTER TABLE "profiles" ADD COLUMN "noClubSuspendedById" UUID;
ALTER TABLE "club_messages" ADD COLUMN "withoutClub" BOOLEAN NOT NULL DEFAULT false;

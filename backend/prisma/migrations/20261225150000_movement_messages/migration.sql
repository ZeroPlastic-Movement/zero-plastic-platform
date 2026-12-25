-- Messages to every Volunteer (super admin only) live beside the chapters' messages, with no chapter.
ALTER TABLE "club_messages" ALTER COLUMN "clubId" DROP NOT NULL;

-- How the phone alerts of a message to everyone went. Null for chapter messages.
ALTER TABLE "club_messages" ADD COLUMN IF NOT EXISTS "pushPhones" INTEGER;
ALTER TABLE "club_messages" ADD COLUMN IF NOT EXISTS "pushAccepted" INTEGER;
ALTER TABLE "club_messages" ADD COLUMN IF NOT EXISTS "pushDoneAt" TIMESTAMP(3);

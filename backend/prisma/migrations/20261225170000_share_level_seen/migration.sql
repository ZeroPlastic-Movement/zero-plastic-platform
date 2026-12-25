-- The app shows a pop-up with a picture to share at first sign-in and at each new level.
-- Holds the marks where the highest level already shown starts (0 = shown before any level). Null: nothing shown yet.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "shareLevelSeen" INTEGER;

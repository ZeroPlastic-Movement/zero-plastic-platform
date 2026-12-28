-- The head office can verify one Volunteer by hand, with a comment (founder, 28 Dec 2026).
ALTER TYPE "VolunteerVerifyMethod" ADD VALUE IF NOT EXISTS 'BY_HAND';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "verifiedById" UUID;

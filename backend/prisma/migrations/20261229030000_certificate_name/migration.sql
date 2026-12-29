-- The name a Volunteer wants on their certificate, when it isn't the name on their profile (founder, 29 Dec 2026).
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "certificateName" TEXT;

-- University advisor of a club: same access as the Coordinator, that club only.
ALTER TABLE "portal_roles" ADD COLUMN IF NOT EXISTS "isAdvisor" BOOLEAN NOT NULL DEFAULT false;

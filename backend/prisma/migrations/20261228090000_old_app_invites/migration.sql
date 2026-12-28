-- One email to each old Volunteer about the new app, and the people who asked for no more.
CREATE TABLE IF NOT EXISTS "old_app_invites" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "oldVolunteerId" INTEGER,
    "status" TEXT NOT NULL,
    "problem" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "reportedAt" TIMESTAMP(3),
    CONSTRAINT "old_app_invites_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "old_app_invites_email_key" ON "old_app_invites"("email");
CREATE INDEX IF NOT EXISTS "old_app_invites_sentAt_idx" ON "old_app_invites"("sentAt");

CREATE TABLE IF NOT EXISTS "email_opt_outs" (
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "email_opt_outs_pkey" PRIMARY KEY ("email")
);

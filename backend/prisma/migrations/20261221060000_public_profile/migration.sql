-- Public profile link a Volunteer can share
ALTER TABLE "users" ADD COLUMN "publicCode" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "users_publicCode_key" ON "users"("publicCode");

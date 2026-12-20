-- CreateEnum
CREATE TYPE "ReminderKind" AS ENUM ('RSVP_CONFIRMED', 'DAYS_3', 'DAY_1', 'HOURS_2', 'FEEDBACK');

-- CreateTable
CREATE TABLE "project_reminders" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "ReminderKind" NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_leader_reminders" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_leader_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "project_reminders_projectId_userId_kind_key" ON "project_reminders"("projectId", "userId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "project_leader_reminders_projectId_kind_key" ON "project_leader_reminders"("projectId", "kind");

-- AddForeignKey
ALTER TABLE "project_reminders" ADD CONSTRAINT "project_reminders_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_reminders" ADD CONSTRAINT "project_reminders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_leader_reminders" ADD CONSTRAINT "project_leader_reminders_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;


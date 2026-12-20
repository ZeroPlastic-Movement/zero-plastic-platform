-- AlterTable
ALTER TABLE "attendances" ADD COLUMN     "siteId" UUID;

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "fixedPoints" INTEGER,
ADD COLUMN     "suggestedPoints" INTEGER;

-- CreateTable
CREATE TABLE "check_in_sites" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "checkInRadiusM" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "check_in_sites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "check_in_sites_projectId_idx" ON "check_in_sites"("projectId");

-- AddForeignKey
ALTER TABLE "check_in_sites" ADD CONSTRAINT "check_in_sites_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;


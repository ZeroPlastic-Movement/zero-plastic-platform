-- AlterEnum
ALTER TYPE "PortalRoleScope" ADD VALUE 'PROJECT';

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "isNational" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "clubId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "project_districts" (
    "projectId" UUID NOT NULL,
    "districtId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_districts_pkey" PRIMARY KEY ("projectId","districtId")
);

-- CreateIndex
CREATE INDEX "project_districts_districtId_idx" ON "project_districts"("districtId");

-- AddForeignKey
ALTER TABLE "project_districts" ADD CONSTRAINT "project_districts_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_districts" ADD CONSTRAINT "project_districts_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;


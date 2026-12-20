-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StudyStatus" AS ENUM ('UNDERGRADUATE', 'GRADUATED', 'NOT_A_STUDENT');

-- CreateTable
CREATE TABLE "portal_signup_links" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_signup_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_registrations" (
    "id" UUID NOT NULL,
    "linkId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "whatsapp" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "nicNumber" TEXT NOT NULL,
    "university" TEXT,
    "studyStatus" "StudyStatus" NOT NULL,
    "workplace" TEXT,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verifyTokenHash" TEXT,
    "verifyExpiresAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "approvedAs" TEXT,
    "portalUserId" UUID,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portal_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_signup_links_tokenHash_key" ON "portal_signup_links"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "portal_registrations_verifyTokenHash_key" ON "portal_registrations"("verifyTokenHash");

-- CreateIndex
CREATE INDEX "portal_registrations_status_createdAt_idx" ON "portal_registrations"("status", "createdAt");

-- CreateIndex
CREATE INDEX "portal_registrations_email_idx" ON "portal_registrations"("email");

-- AddForeignKey
ALTER TABLE "portal_registrations" ADD CONSTRAINT "portal_registrations_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "portal_signup_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;


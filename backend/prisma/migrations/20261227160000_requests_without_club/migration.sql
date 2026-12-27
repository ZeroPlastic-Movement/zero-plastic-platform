-- Volunteers without a club can claim gems and ask for letters. The head office checks them, so there is no club.
ALTER TABLE "gem_claims" ALTER COLUMN "clubId" DROP NOT NULL;
ALTER TABLE "recommendation_letters" ALTER COLUMN "clubId" DROP NOT NULL;

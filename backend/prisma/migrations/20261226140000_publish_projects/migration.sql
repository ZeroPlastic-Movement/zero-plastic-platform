-- Publishing finished projects (founder, 26 Dec 2026). Rules: docs/DECISIONS.md "Publishing finished projects".
ALTER TYPE "PortalRoleScope" ADD VALUE IF NOT EXISTS 'SOCIAL_MEDIA';

DO $$ BEGIN CREATE TYPE "PublishBrand" AS ENUM ('ZEROPLASTIC', 'IMPACT_CENTER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PublishChannel" AS ENUM ('FACEBOOK', 'LINKEDIN', 'INSTAGRAM', 'WEBSITE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PublishStatus" AS ENUM ('POSTING', 'POSTED', 'FAILED', 'UNSURE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PublishTextStatus" AS ENUM ('WRITING', 'READY', 'FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "project_publications" (
    "projectId" UUID NOT NULL,
    "brand" "PublishBrand" NOT NULL DEFAULT 'ZEROPLASTIC',
    "caption" TEXT,
    "blogTitle" TEXT,
    "blogPost" TEXT,
    "photoUrls" TEXT[],
    "textStatus" "PublishTextStatus",
    "textStartedAt" TIMESTAMP(3),
    "notPublishing" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_publications_pkey" PRIMARY KEY ("projectId"),
    CONSTRAINT "project_publications_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "publication_posts" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "brand" "PublishBrand" NOT NULL,
    "channel" "PublishChannel" NOT NULL,
    "status" "PublishStatus" NOT NULL DEFAULT 'POSTING',
    "link" TEXT,
    "error" TEXT,
    "title" TEXT,
    "text" TEXT NOT NULL,
    "photoUrls" TEXT[],
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "publication_posts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "publication_posts_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "publication_posts_projectId_createdAt_idx" ON "publication_posts"("projectId", "createdAt");
-- Never the same project twice on the same page, even with two clicks at once.
CREATE UNIQUE INDEX IF NOT EXISTS "publication_posts_one_per_channel"
  ON "publication_posts"("projectId", "brand", "channel") WHERE "status" <> 'FAILED';

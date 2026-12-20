-- CreateTable
CREATE TABLE "chapter_month_awards" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "clubId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "scores" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chapter_month_awards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chapter_month_awards_userId_idx" ON "chapter_month_awards"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "chapter_month_awards_month_clubId_key" ON "chapter_month_awards"("month", "clubId");

-- AddForeignKey
ALTER TABLE "chapter_month_awards" ADD CONSTRAINT "chapter_month_awards_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chapter_month_awards" ADD CONSTRAINT "chapter_month_awards_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Extra marks on national projects, on top of 1 a minute (founder, 1 Jan 2027). 0 = none, as for every project so far.
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "extraMarks" INTEGER NOT NULL DEFAULT 0;

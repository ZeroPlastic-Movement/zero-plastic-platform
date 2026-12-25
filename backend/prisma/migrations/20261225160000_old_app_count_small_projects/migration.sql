-- Only test projects are left out now. Small projects count again, unless a person left one out.
UPDATE "old_app_projects" SET "leftOut" = NULL WHERE "leftOut" = 'FEW_PEOPLE';

UPDATE "old_app_entries" e SET "excluded" = NOT COALESCE(p."decidedCounted", p."leftOut" IS NULL)
FROM "old_app_projects" p
WHERE p."id" = e."projectId" AND e."excluded" IS DISTINCT FROM (NOT COALESCE(p."decidedCounted", p."leftOut" IS NULL));

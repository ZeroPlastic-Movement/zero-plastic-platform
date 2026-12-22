-- Welcome bonus: 25 gems, once per Volunteer, after they finish "Your details".
-- seenAt records that the app showed the celebration, so it never shows twice (even after a reinstall).
ALTER TABLE "gem_awards" ADD COLUMN IF NOT EXISTS "seenAt" TIMESTAMP(3);

-- A built-in automatic activity, so the super admin can change the number of gems (0 stops the offer).
INSERT INTO "gem_activities" ("id", "key", "name", "description", "gems", "kind", "compulsory", "sortOrder", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || 'WELCOME')::uuid, 'WELCOME', 'Welcome bonus',
       'A gift for joining the app and filling in your details. Given automatically, once.', 25, 'AUTO', false, 0, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "gem_activities" WHERE "key" = 'WELCOME' OR "name" = 'Welcome bonus');

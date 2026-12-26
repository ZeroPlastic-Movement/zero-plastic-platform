-- University club for Edith Cowan University Sri Lanka (ECU), Colombo, one of the active clubs.
-- Not created again if someone already made it in the portal. Safe to run again.
INSERT INTO "clubs" ("id", "districtId", "type", "name", "university", "emailDomains", "status", "alertsOff", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || 'ECU')::uuid, d."id", 'UNIVERSITY',
       'Edith Cowan University Sri Lanka (ECU) Club',
       'Edith Cowan University Sri Lanka (ECU)',
       ARRAY['ecu.edu.lk', 'ecu.edu.au'], 'ACTIVE', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (SELECT "id" FROM "districts"
         WHERE lower("name") IN ('colombo', 'colombo district')
         ORDER BY ("name" = 'Colombo') DESC
         LIMIT 1) d
 WHERE NOT EXISTS (
   SELECT 1 FROM "clubs"
    WHERE "deletedAt" IS NULL AND "type" = 'UNIVERSITY'
      AND concat_ws(' ', "name", "university") ~* '\mECU\M|edith cowan'
 );

UPDATE "clubs" SET "performing" = true
 WHERE "deletedAt" IS NULL AND "type" = 'UNIVERSITY' AND "status" = 'ACTIVE'
   AND concat_ws(' ', "name", "university") ~* '\mECU\M|edith cowan';

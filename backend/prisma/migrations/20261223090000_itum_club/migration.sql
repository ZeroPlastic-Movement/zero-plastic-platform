-- University club for the Institute of Technology, University of Moratuwa (ITUM). It is separate
-- from the University of Moratuwa club. The campus is at Diyagama, Homagama (Colombo District).
-- Skipped if someone already created an ITUM club in the portal. Safe to run again.
INSERT INTO "clubs" ("id", "districtId", "type", "name", "university", "logoUrl", "emailDomains", "status", "alertsOff", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || 'ITUM')::uuid, d."id", 'UNIVERSITY',
       'Institute of Technology, University of Moratuwa (ITUM) Club',
       'Institute of Technology, University of Moratuwa (ITUM)',
       'https://portal.zeroplasticmovement.org/clubs/itum.png',
       ARRAY['itum.mrt.ac.lk'], 'ACTIVE', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (SELECT "id" FROM "districts"
         WHERE lower("name") IN ('colombo', 'colombo district')
         ORDER BY ("name" = 'Colombo') DESC
         LIMIT 1) d
 WHERE NOT EXISTS (
   SELECT 1 FROM "clubs"
    WHERE "deletedAt" IS NULL AND "type" = 'UNIVERSITY'
      AND (concat_ws(' ', "name", "university") ~* '\mITUM\M'
           OR concat_ws(' ', "name", "university") ~* 'institute of technology.*moratuwa')
 );

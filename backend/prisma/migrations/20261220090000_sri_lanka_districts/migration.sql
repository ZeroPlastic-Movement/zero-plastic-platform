-- Districts are Sri Lanka's 25 administrative districts. Each has one district club
-- ("Colombo District Club") at the top; university chapters sit under the district.
-- Matches districts already named "X" or "X District", and moves any existing
-- "X District Club" into its district. Safe to run on a database that has some of them.
DO $$
DECLARE
  d_name TEXT;
  d_id UUID;
  c_id UUID;
BEGIN
  FOREACH d_name IN ARRAY ARRAY[
    'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna',
    'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala',
    'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya'
  ]
  LOOP
    SELECT "id" INTO d_id FROM "districts"
      WHERE lower("name") IN (lower(d_name), lower(d_name || ' District'))
      ORDER BY ("name" = d_name) DESC
      LIMIT 1;
    IF d_id IS NULL THEN
      d_id := md5(random()::text || clock_timestamp()::text || d_name)::uuid;
      INSERT INTO "districts" ("id", "name", "alertsOff", "createdAt", "updatedAt")
        VALUES (d_id, d_name, ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
    END IF;

    SELECT "id" INTO c_id FROM "clubs"
      WHERE "deletedAt" IS NULL AND lower("name") = lower(d_name || ' District Club')
      LIMIT 1;
    IF c_id IS NULL THEN
      INSERT INTO "clubs" ("id", "districtId", "type", "name", "status", "alertsOff", "createdAt", "updatedAt")
        VALUES (md5(random()::text || clock_timestamp()::text || d_name || 'club')::uuid, d_id, 'DISTRICT',
                d_name || ' District Club', 'ACTIVE', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
    ELSE
      UPDATE "clubs" SET "districtId" = d_id, "type" = 'DISTRICT', "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = c_id;
    END IF;
    d_id := NULL;
    c_id := NULL;
  END LOOP;
END $$;

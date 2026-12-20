-- One university chapter for each Sri Lankan state university and recognised
-- degree-awarding institute, under the district of its main campus.
-- Skips any university that already has a chapter (matched by its university name).
DO $$
DECLARE
  u TEXT[];
  d_id UUID;
BEGIN
  FOREACH u SLICE 1 IN ARRAY ARRAY[
    ARRAY['University of Colombo', 'Colombo'],
    ARRAY['Eastern University, Sri Lanka', 'Batticaloa'],
    ARRAY['University of Jaffna', 'Jaffna'],
    ARRAY['University of Kelaniya', 'Gampaha'],
    ARRAY['University of Moratuwa', 'Colombo'],
    ARRAY['The Open University of Sri Lanka', 'Colombo'],
    ARRAY['University of Peradeniya', 'Kandy'],
    ARRAY['Rajarata University of Sri Lanka', 'Anuradhapura'],
    ARRAY['University of Ruhuna', 'Matara'],
    ARRAY['Sabaragamuwa University of Sri Lanka', 'Ratnapura'],
    ARRAY['South Eastern University of Sri Lanka', 'Ampara'],
    ARRAY['University of Sri Jayewardenepura', 'Colombo'],
    ARRAY['Uva Wellassa University', 'Badulla'],
    ARRAY['University of the Visual and Performing Arts', 'Colombo'],
    ARRAY['Wayamba University of Sri Lanka', 'Kurunegala'],
    ARRAY['Gampaha Wickramarachchi University of Indigenous Medicine', 'Gampaha'],
    ARRAY['University of Vavuniya', 'Vavuniya'],
    ARRAY['Buddhasravaka Bhiksu University', 'Anuradhapura'],
    ARRAY['Buddhist and Pali University of Sri Lanka', 'Colombo'],
    ARRAY['General Sir John Kotelawala Defence University', 'Colombo'],
    ARRAY['Ocean University of Sri Lanka', 'Colombo'],
    ARRAY['University of Vocational Technology', 'Colombo'],
    ARRAY['Aquinas College of Higher Studies', 'Colombo'],
    ARRAY['CINEC Campus', 'Colombo'],
    ARRAY['Horizon Campus', 'Colombo'],
    ARRAY['Saegis Campus', 'Colombo'],
    ARRAY['Institute of Chartered Accountants of Sri Lanka', 'Colombo'],
    ARRAY['Institute of Surveying and Mapping', 'Badulla'],
    ARRAY['Institute of Technological Studies', 'Colombo'],
    ARRAY['KAATSU International University', 'Colombo'],
    ARRAY['National Institute of Business Management', 'Colombo'],
    ARRAY['National Institute of Social Development', 'Gampaha'],
    ARRAY['NSBM Green University', 'Colombo'],
    ARRAY['SANASA Campus', 'Kegalle'],
    ARRAY['South Asian Institute of Technology and Medicine', 'Colombo'],
    ARRAY['Sri Lanka Institute of Development Administration', 'Colombo'],
    ARRAY['Sri Lanka Institute of Information Technology (SLIIT)', 'Colombo'],
    ARRAY['Sri Lanka Institute of Nanotechnology', 'Colombo'],
    ARRAY['Sri Lanka International Buddhist Academy', 'Kandy'],
    ARRAY['ESOFT Metro Campus', 'Colombo'],
    ARRAY['International College of Business and Technology (ICBT)', 'Colombo'],
    ARRAY['SLTC Research University', 'Colombo'],
    ARRAY['Business Management School (BMS)', 'Colombo'],
    ARRAY['Royal Institute Colombo', 'Colombo'],
    ARRAY['International Institute of Health Sciences', 'Gampaha'],
    ARRAY['Benedict XVI Catholic Institute of Higher Education', 'Gampaha'],
    ARRAY['Institute of Chemistry Ceylon', 'Colombo']
  ]
  LOOP
    SELECT "id" INTO d_id FROM "districts"
      WHERE lower("name") IN (lower(u[2]), lower(u[2] || ' District'))
      ORDER BY ("name" = u[2]) DESC
      LIMIT 1;
    IF d_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "clubs"
        WHERE "deletedAt" IS NULL AND "type" = 'UNIVERSITY'
          AND (lower("university") = lower(u[1]) OR lower("name") = lower(u[1] || ' Club'))
    ) THEN
      INSERT INTO "clubs" ("id", "districtId", "type", "name", "university", "status", "alertsOff", "createdAt", "updatedAt")
        VALUES (md5(random()::text || clock_timestamp()::text || u[1])::uuid, d_id, 'UNIVERSITY',
                u[1] || ' Club', u[1], 'ACTIVE', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
    END IF;
    d_id := NULL;
  END LOOP;
END $$;

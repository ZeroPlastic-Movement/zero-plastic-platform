-- The clubs the founder named as active on 26 Dec 2026. All other clubs stay pending.
-- Later changes are made in the portal (Chapters: Make active, Move to pending).
UPDATE "clubs" SET "performing" = true
 WHERE "type" = 'UNIVERSITY' AND "deletedAt" IS NULL AND "status" = 'ACTIVE'
   AND "university" IN (
     'Sabaragamuwa University of Sri Lanka',
     'University of Peradeniya',
     'Institute of Technology, University of Moratuwa (ITUM)',
     'University of Vavuniya',
     'The Open University of Sri Lanka',
     'National Institute of Social Development',
     'Ocean University of Sri Lanka',
     'University of Kelaniya',
     'Wayamba University of Sri Lanka',
     'CINEC Campus',
     'Sri Lanka International Buddhist Academy',
     'National Institute of Business Management',
     'University of Ruhuna',
     'University of Colombo',
     'Rajarata University of Sri Lanka',
     'Uva Wellassa University'
   );

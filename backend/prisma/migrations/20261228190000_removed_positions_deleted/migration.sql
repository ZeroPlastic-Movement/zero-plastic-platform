-- Founder, 28 Dec 2026: an Exco or board position a leader removes is deleted, not kept as "Removed".
-- Deletes the ones removed earlier, but only where the permanent audit log has the removal, so who,
-- which position and why stay on record. Positions that ended because the Volunteer changed club or
-- was blacklisted have no such entry and stay as history. Safe to run again.
DELETE FROM "club_positions" p
WHERE p."status" = 'REMOVED'
  AND EXISTS (
    SELECT 1 FROM "audit_logs" a
    WHERE a."targetType" = 'position'
      AND a."targetId" = p."id"::text
      AND a."changes" -> 'status' ->> 'to' = 'REMOVED'
  );

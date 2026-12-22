-- The portal lists Volunteers by registration date, newest first.
CREATE INDEX IF NOT EXISTS "users_createdAt_idx" ON "users"("createdAt");

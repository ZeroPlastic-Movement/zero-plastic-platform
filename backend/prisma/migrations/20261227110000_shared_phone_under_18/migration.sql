-- Under-18s may share a parent's mobile number. The API keeps an adult's number to one adult account.
DROP INDEX "users_phone_key";
CREATE INDEX "users_phone_idx" ON "users"("phone");

-- Existing sessions were issued with an eight-hour lifetime. Recover the
-- original issue time from the old deadline and apply the new 30-minute limit.
UPDATE auth_sessions
SET expires_at = expires_at - INTERVAL '7 hours 30 minutes'
WHERE expires_at > CURRENT_TIMESTAMP;

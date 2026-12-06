-- Guest posting: visitors can publish ads with just a name and phone number.
-- A guest gets a lightweight profile (no email/password) kept in their browser session.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest INTEGER NOT NULL DEFAULT 0;

-- Keyed hash of the signup IP, used only to rate-limit guest profile creation
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_ip_hash TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_users_signup_ip ON users(signup_ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_listings_user_created ON listings(user_id, created_at);

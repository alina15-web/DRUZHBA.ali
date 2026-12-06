-- Remove the demo marketplace content that earlier versions seeded on first start,
-- plus the accounts left behind by automated end-to-end tests (@example.test).
-- Deleting a user cascades to their listings, shops, favorites, chats, payments
-- and notifications. Real users' data is not touched.

-- The demo banner keeps no owner link once its user is gone, so remove it first
DELETE FROM ad_banners
WHERE company_name = 'Al-Farabi Business Plaza'
  AND (user_id IS NULL OR user_id IN (SELECT id FROM users WHERE email = 'elitdom@druzhba.kg'));

DELETE FROM users
WHERE email IN ('azamat@druzhba.kg', 'elitdom@druzhba.kg', 'bekbolot@druzhba.kg', 'tumar@druzhba.kg')
   OR email LIKE '%@example.test';

DELETE FROM app_settings WHERE key = 'demo_seeded';

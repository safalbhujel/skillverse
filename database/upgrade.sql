-- Run once on older XAMPP (MariaDB) installations. Preserves accounts and listings.
USE skillverse_db;
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS phone VARCHAR(50),
    ADD COLUMN IF NOT EXISTS phone_number VARCHAR(20),
    ADD COLUMN IF NOT EXISTS messenger_username VARCHAR(100),
    ADD COLUMN IF NOT EXISTS instagram_username VARCHAR(100),
    ADD COLUMN IF NOT EXISTS facebook_url VARCHAR(255);

-- incidents.user_id holds the suspect's account ID (text such as "4d169b17"), not an
-- investigator. Older schema.sql versions made it an integer reference to users,
-- which broke opening cases on fresh installs. Safe to run on any database.
ALTER TABLE incidents DROP CONSTRAINT IF EXISTS incidents_user_id_fkey;
ALTER TABLE incidents ALTER COLUMN user_id TYPE VARCHAR(255) USING user_id::text;

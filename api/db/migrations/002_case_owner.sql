-- Ties each case to the investigator who created it, so web and mobile can show
-- "my cases" for the same Firebase account. incidents.user_id stays as the
-- suspect/entity the case is about.
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id);
CREATE INDEX IF NOT EXISTS idx_incidents_created_by ON incidents(created_by);

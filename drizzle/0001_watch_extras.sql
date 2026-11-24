-- Duplicate watch entries (legacy "Duplicate" button) may share a path, and entries can be archived.
DROP INDEX IF EXISTS watch_profile_path;
ALTER TABLE watch_entries ADD COLUMN IF NOT EXISTS save_group boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS profiles (
  name text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS settings (
  profile text NOT NULL REFERENCES profiles(name) ON DELETE CASCADE,
  key text NOT NULL,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile, key)
);
CREATE TABLE IF NOT EXISTS watch_entries (
  id serial PRIMARY KEY,
  profile text NOT NULL REFERENCES profiles(name) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '',
  path text NOT NULL,
  kind text NOT NULL DEFAULT 'file' CHECK (kind IN ('file','folder')),
  pattern text NOT NULL DEFAULT '.log$',
  recursive boolean NOT NULL DEFAULT false,
  alert_enabled boolean NOT NULL DEFAULT true,
  exclude_trim boolean NOT NULL DEFAULT false,
  grep_filter text NOT NULL DEFAULT '',
  auto_delete_files text NOT NULL DEFAULT '',
  group_name text NOT NULL DEFAULT '',
  file_info jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS watch_profile_path ON watch_entries (profile, path);
CREATE INDEX IF NOT EXISTS watch_profile_order ON watch_entries (profile, sort_order);
CREATE TABLE IF NOT EXISTS config_backups (
  id serial PRIMARY KEY,
  profile text NOT NULL REFERENCES profiles(name) ON DELETE CASCADE,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS log_history (
  id serial PRIMARY KEY,
  profile text NOT NULL REFERENCES profiles(name) ON DELETE CASCADE,
  path text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('history','archive')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS history_profile_path ON log_history (profile, path);

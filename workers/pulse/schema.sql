CREATE TABLE IF NOT EXISTS sites (
  site_key TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  commit_sha TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'browser',
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  site_key TEXT NOT NULL,
  version TEXT NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS snapshots (
  bucket_ts INTEGER PRIMARY KEY,
  latest_version TEXT NOT NULL,
  sites_total INTEGER NOT NULL,
  sites_uptodate INTEGER NOT NULL,
  sites_outdated INTEGER NOT NULL,
  sessions_total INTEGER NOT NULL,
  sessions_uptodate INTEGER NOT NULL,
  sessions_outdated INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sites_last_seen ON sites (last_seen);
CREATE INDEX IF NOT EXISTS idx_sessions_last_seen ON sessions (last_seen);
CREATE INDEX IF NOT EXISTS idx_snapshots_bucket_ts ON snapshots (bucket_ts);

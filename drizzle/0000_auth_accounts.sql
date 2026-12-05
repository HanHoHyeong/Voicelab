CREATE TABLE IF NOT EXISTS auth_accounts (
  contact_key TEXT PRIMARY KEY NOT NULL,
  id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_send_limits (
  key TEXT PRIMARY KEY NOT NULL,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_send_limits_expires ON auth_send_limits (expires);

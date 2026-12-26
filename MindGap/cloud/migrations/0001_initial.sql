-- SQLite transactions are managed by D1. No remote data, credentials or seed users.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL,
  epoch INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  manifest TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(manifest)),
  size INTEGER NOT NULL DEFAULT 0 CHECK (size BETWEEN 0 AND 134217728)
);

CREATE TABLE sessions (
  digest TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_by_owner ON sessions(owner);
CREATE INDEX sessions_by_expiry ON sessions(expires);

-- Separate small metadata from large payload rows. Publishing a manifest never
-- rewrites the ciphertext. NULL expiration means a member of the current head.
CREATE TABLE chunks (
  id INTEGER PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  block TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 524288),
  checksum TEXT NOT NULL,
  expires INTEGER,
  UNIQUE(owner, block)
);
CREATE INDEX chunks_by_expiry ON chunks(expires) WHERE expires IS NOT NULL;
CREATE TABLE payloads (
  id INTEGER PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE,
  body BLOB NOT NULL CHECK (length(body) BETWEEN 1 AND 524288)
);

-- Both per-user totals and the shared pool include staged and retired data.
CREATE TABLE usage (
  owner TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes >= 0),
  items INTEGER NOT NULL DEFAULT 0 CHECK(items >= 0)
);
INSERT INTO usage(owner) VALUES ('*');
CREATE TRIGGER init_usage AFTER INSERT ON accounts BEGIN
  INSERT INTO usage(owner) VALUES (NEW.id);
END;
CREATE TRIGGER clear_usage AFTER DELETE ON accounts BEGIN
  DELETE FROM usage WHERE owner = OLD.id;
END;
CREATE TRIGGER occupy AFTER INSERT ON chunks BEGIN
  UPDATE usage SET bytes = bytes + NEW.bytes, items = items + 1 WHERE owner IN (NEW.owner, '*');
END;
CREATE TRIGGER release_bytes AFTER DELETE ON chunks BEGIN
  UPDATE usage SET bytes = bytes - OLD.bytes, items = items - 1 WHERE owner IN (OLD.owner, '*');
END;

-- A failed revision CAS runs neither trigger. Keep removed chunks for readers
-- that just fetched the previous head; never expire someone else's pending PUT.
CREATE TRIGGER publish_snapshot AFTER UPDATE OF manifest ON accounts
WHEN OLD.manifest <> NEW.manifest BEGIN
  UPDATE chunks SET expires = NULL
  WHERE owner = NEW.id AND expires IS NOT NULL
    AND block IN (SELECT value FROM json_each(NEW.manifest));
  UPDATE chunks SET expires = (unixepoch()+120)*1000
  WHERE owner = NEW.id AND expires IS NULL
    AND block NOT IN (SELECT value FROM json_each(NEW.manifest));
END;

CREATE TRIGGER revoke_sessions AFTER UPDATE OF epoch ON accounts BEGIN
  DELETE FROM sessions WHERE owner = NEW.id;
END;

CREATE TABLE rooms (
  room TEXT PRIMARY KEY,
  offer TEXT,
  answer TEXT,
  expires INTEGER NOT NULL
);
CREATE INDEX rooms_by_expiry ON rooms(expires);

CREATE TABLE limits (
  bucket TEXT PRIMARY KEY,
  amount INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX limits_by_expiry ON limits(expires);

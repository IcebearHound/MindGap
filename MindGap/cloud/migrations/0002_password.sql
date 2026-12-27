-- NULL on both columns identifies an existing MG1 account. Keep its ID,
-- snapshot, quota and attached sessions intact until the owner upgrades.
ALTER TABLE accounts ADD COLUMN password_salt TEXT;
ALTER TABLE accounts ADD COLUMN wrapped TEXT;

-- Give unknown names a stable, indistinguishable response to the salt lookup.
CREATE TABLE password_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  padding TEXT NOT NULL
);
INSERT INTO password_settings VALUES (1, hex(randomblob(32)));

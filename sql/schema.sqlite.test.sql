PRAGMA foreign_keys = ON;

CREATE TABLE organization (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

-- Mirrors the Better Auth Organization plugin's member fields used here.
-- No invented status column: removing a member removes this row.
CREATE TABLE member (
  id TEXT PRIMARY KEY,
  organizationId TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  userId TEXT NOT NULL,
  role TEXT NOT NULL,
  UNIQUE (organizationId, userId)
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  organizationId TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX documents_organization_id_id_idx
  ON documents (organizationId, id);

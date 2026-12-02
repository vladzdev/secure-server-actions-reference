-- Better Auth owns its organization/member tables. Generate those tables from
-- the configured Better Auth instance with the Better Auth CLI.
-- This file contains only the application-owned document table.

CREATE TABLE IF NOT EXISTS documents (
  id text PRIMARY KEY,
  "organizationId" text NOT NULL REFERENCES "organization" (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS documents_organization_id_id_idx
  ON documents ("organizationId", id);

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

-- Better Auth's generated member schema does not declare a composite unique
-- constraint for (organization_id, user_id). The reference project applies
-- this as a separate repeatable migration after checking for duplicates.
CREATE UNIQUE INDEX IF NOT EXISTS member_organization_user_unique_idx
  ON "member" (organization_id, user_id);

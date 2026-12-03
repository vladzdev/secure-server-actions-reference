-- Better Auth generates member indexes for organizationId and userId separately.
-- A user should have one membership row per organization; multiple roles belong
-- in the row's comma-separated role field.
CREATE UNIQUE INDEX IF NOT EXISTS member_organization_user_unique_idx
  ON "member" ("organization_id", "user_id");

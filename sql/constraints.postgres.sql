-- Better Auth generates member indexes for organizationId and userId separately.
-- A user should have one membership row per organization; multiple roles belong
-- in the row's comma-separated role field.
CREATE UNIQUE INDEX IF NOT EXISTS member_organization_user_unique_idx
  ON "member" ("organization_id", "user_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'documents_title_length_check'
      AND conrelid = 'documents'::regclass
  ) THEN
    ALTER TABLE documents
      ADD CONSTRAINT documents_title_length_check
      CHECK (char_length(title) BETWEEN 1 AND 120);
  END IF;
END;
$$;

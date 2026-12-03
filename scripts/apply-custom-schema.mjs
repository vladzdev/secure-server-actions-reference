import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const databaseURL = process.env.DATABASE_URL;

if (!databaseURL) {
  throw new Error('DATABASE_URL is required to apply PostgreSQL constraints');
}

const pool = new Pool({
  connectionString: databaseURL,
  application_name: 'secure-server-actions-schema',
});

try {
  const duplicates = await pool.query(`
    SELECT organization_id, user_id, count(*)::int AS row_count
    FROM "member"
    GROUP BY organization_id, user_id
    HAVING count(*) > 1
    LIMIT 5
  `);

  if (duplicates.rows.length > 0) {
    throw new Error(
      `Cannot enforce one membership per user and organization. Resolve duplicate rows first: ${JSON.stringify(duplicates.rows)}`,
    );
  }

  const sql = await readFile(
    path.join(root, 'sql', 'constraints.postgres.sql'),
    'utf8',
  );
  await pool.query(sql);

  const index = await pool.query(
    `SELECT
       idx.indisunique AS is_unique,
       idx.indisvalid AS is_valid,
       pg_get_indexdef(idx.indexrelid) AS index_definition
     FROM pg_class AS index_table
     JOIN pg_index AS idx ON idx.indexrelid = index_table.oid
     JOIN pg_class AS target_table ON target_table.oid = idx.indrelid
     JOIN pg_namespace AS target_schema ON target_schema.oid = target_table.relnamespace
     WHERE target_schema.nspname = 'public'
       AND target_table.relname = 'member'
       AND index_table.relname = 'member_organization_user_unique_idx'`,
  );

  assert.equal(index.rowCount, 1, 'membership uniqueness index must exist');
  assert.equal(index.rows[0].is_unique, true, 'membership index must be unique');
  assert.equal(index.rows[0].is_valid, true, 'membership index must be valid');
  assert.match(
    index.rows[0].index_definition,
    /\(organization_id, user_id\)/i,
    'membership index must cover organization_id and user_id in that order',
  );

  const titleConstraint = await pool.query(
    `SELECT
       convalidated AS is_validated,
       pg_get_constraintdef(oid) AS definition
     FROM pg_constraint
     WHERE conrelid = 'public.documents'::regclass
       AND conname = 'documents_title_length_check'`,
  );
  assert.equal(titleConstraint.rowCount, 1, 'document title length constraint must exist');
  assert.equal(titleConstraint.rows[0].is_validated, true, 'document title constraint must be validated');
  assert.match(titleConstraint.rows[0].definition, /char_length\(title\)/i);
  assert.match(titleConstraint.rows[0].definition, />= 1/);
  assert.match(titleConstraint.rows[0].definition, /<= 120/);

  process.stdout.write('Membership and document constraints are installed.\n');
} finally {
  await pool.end();
}

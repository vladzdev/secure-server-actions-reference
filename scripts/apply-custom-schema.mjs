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
    `SELECT indexdef
     FROM pg_indexes
     WHERE schemaname = current_schema()
       AND tablename = 'member'
       AND indexname = 'member_organization_user_unique_idx'`,
  );

  assert.equal(index.rowCount, 1, 'membership uniqueness index must exist');
  assert.match(index.rows[0].indexdef, /UNIQUE INDEX/i);
  const titleConstraint = await pool.query(
    `SELECT conname
     FROM pg_constraint
     WHERE conrelid = 'documents'::regclass
       AND conname = 'documents_title_length_check'`,
  );
  assert.equal(titleConstraint.rowCount, 1, 'document title length constraint must exist');
  process.stdout.write('Membership and document constraints are installed.\\n');
} finally {
  await pool.end();
}

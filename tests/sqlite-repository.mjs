import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { hasDocumentPermission } from '../src/lib/auth/document-permissions.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(resolve(here, '../sql/schema.sqlite.test.sql'), 'utf8');

export function createTestDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  return db;
}

/**
 * Test adapter for the production repository contract. SQLite uses BEGIN
 * IMMEDIATE as its write lock; PostgreSQL uses SELECT ... FOR UPDATE on the
 * membership row in the application implementation.
 */
export function createSqliteDocumentRepository(db) {
  return {
    async updateDocumentForUser(input) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const membership = db.prepare(`
          SELECT role
          FROM member
          WHERE organizationId = ? AND userId = ?
          LIMIT 1
        `).get(input.organizationId, input.userId);

        if (!membership || !hasDocumentPermission(membership.role, 'update')) {
          db.exec('ROLLBACK');
          return false;
        }

        const result = db.prepare(`
          UPDATE documents
          SET title = ?, updatedAt = CURRENT_TIMESTAMP
          WHERE id = ? AND organizationId = ?
        `).run(input.title, input.documentId, input.organizationId);

        db.exec('COMMIT');
        return result.changes === 1;
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch {}
        throw error;
      }
    },
  };
}

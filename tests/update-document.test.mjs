import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { runUpdateDocumentCommand } from '../src/server/update-document-command.mjs';
import { createTestDatabase, createSqliteDocumentRepository } from './sqlite-repository.mjs';
import { seedScenario } from './fixtures.mjs';

let db;
let repository;

beforeEach(() => {
  db = createTestDatabase();
  seedScenario(db);
  repository = createSqliteDocumentRepository(db);
});

afterEach(() => db.close());

function form({ organizationId = 'org-acme', documentId = 'doc-acme', title = 'Updated title', ...extra } = {}) {
  const data = new FormData();
  data.set('organizationId', organizationId);
  data.set('documentId', documentId);
  data.set('title', title);
  for (const [key, value] of Object.entries(extra)) data.set(key, value);
  return data;
}

function readTitle(id) {
  return db.prepare('SELECT title FROM documents WHERE id = ?').get(id)?.title;
}

async function submit(data, userId) {
  return runUpdateDocumentCommand({
    formData: data,
    getCurrentUserId: async () => userId,
    updateDocument: repository.updateDocumentForUser,
  });
}

test('owner can update a document in their organization', async () => {
  assert.deepEqual(await submit(form(), 'user-alice'), { ok: true });
  assert.equal(readTitle('doc-acme'), 'Updated title');
});

test('editor can update a document in their organization', async () => {
  assert.deepEqual(await submit(form(), 'user-bob'), { ok: true });
  assert.equal(readTitle('doc-acme'), 'Updated title');
});

test('member without document:update cannot update', async () => {
  assert.deepEqual(await submit(form(), 'user-carol'), {
    ok: false,
    code: 'NOT_FOUND_OR_FORBIDDEN',
  });
  assert.equal(readTitle('doc-acme'), 'Acme original');
});

test('Better Auth multi-role membership grants the permission when one role allows it', async () => {
  assert.deepEqual(await submit(form(), 'user-dave'), { ok: true });
  assert.equal(readTitle('doc-acme'), 'Updated title');
});

test('the same user is authorized by the role in the selected organization, not their strongest role elsewhere', async () => {
  assert.deepEqual(
    await submit(form({ organizationId: 'org-globex', documentId: 'doc-globex' }), 'user-alice'),
    { ok: false, code: 'NOT_FOUND_OR_FORBIDDEN' },
  );
  assert.equal(readTitle('doc-globex'), 'Globex original');
});

test('a role-name prefix does not accidentally grant permission', async () => {
  assert.deepEqual(await submit(form(), 'user-erin'), {
    ok: false,
    code: 'NOT_FOUND_OR_FORBIDDEN',
  });
  assert.equal(readTitle('doc-acme'), 'Acme original');
});

test('Acme editor cannot target a Globex document by changing the document ID', async () => {
  assert.deepEqual(await submit(form({ documentId: 'doc-globex' }), 'user-bob'), {
    ok: false,
    code: 'NOT_FOUND_OR_FORBIDDEN',
  });
  assert.equal(readTitle('doc-globex'), 'Globex original');
});

test('a forged organization ID does not grant membership in that organization', async () => {
  assert.deepEqual(await submit(form({ organizationId: 'org-globex', documentId: 'doc-globex' }), 'user-bob'), {
    ok: false,
    code: 'NOT_FOUND_OR_FORBIDDEN',
  });
  assert.equal(readTitle('doc-globex'), 'Globex original');
});

test('a removed membership no longer authorizes the user', async () => {
  db.prepare('DELETE FROM member WHERE organizationId = ? AND userId = ?')
    .run('org-acme', 'user-bob');
  assert.deepEqual(await submit(form(), 'user-bob'), {
    ok: false,
    code: 'NOT_FOUND_OR_FORBIDDEN',
  });
  assert.equal(readTitle('doc-acme'), 'Acme original');
});

test('userId and role submitted by the browser are ignored', async () => {
  const result = await submit(
    form({ userId: 'user-alice', role: 'owner' }),
    'user-carol',
  );
  assert.deepEqual(result, {
    ok: false,
    code: 'NOT_FOUND_OR_FORBIDDEN',
  });
  assert.equal(readTitle('doc-acme'), 'Acme original');
});

test('anonymous caller is rejected before the repository is called', async () => {
  let repositoryCalled = false;
  const result = await runUpdateDocumentCommand({
    formData: form(),
    getCurrentUserId: async () => null,
    updateDocument: async () => {
      repositoryCalled = true;
      return true;
    },
  });
  assert.deepEqual(result, { ok: false, code: 'UNAUTHENTICATED' });
  assert.equal(repositoryCalled, false);
});

test('invalid FormData is rejected before session lookup and mutation', async () => {
  let sessionLookupCalled = false;
  let repositoryCalled = false;
  const data = new FormData();
  data.set('organizationId', 'org-acme');
  data.set('documentId', 'doc-acme');
  data.set('title', '   ');

  const result = await runUpdateDocumentCommand({
    formData: data,
    getCurrentUserId: async () => {
      sessionLookupCalled = true;
      return 'user-alice';
    },
    updateDocument: async () => {
      repositoryCalled = true;
      return true;
    },
  });

  assert.deepEqual(result, { ok: false, code: 'INVALID_INPUT' });
  assert.equal(sessionLookupCalled, false);
  assert.equal(repositoryCalled, false);
});

test('same generic denial is returned for missing and unauthorized documents', async () => {
  const wrongTenant = await submit(form({ documentId: 'doc-globex' }), 'user-alice');
  const missing = await submit(form({ documentId: 'does-not-exist' }), 'user-alice');
  assert.deepEqual(wrongTenant, { ok: false, code: 'NOT_FOUND_OR_FORBIDDEN' });
  assert.deepEqual(missing, { ok: false, code: 'NOT_FOUND_OR_FORBIDDEN' });
});

test('blank organization and document selectors are rejected after trimming', async () => {
  assert.deepEqual(await submit(form({ organizationId: '   ' }), 'user-alice'), {
    ok: false,
    code: 'INVALID_INPUT',
  });
  assert.deepEqual(await submit(form({ documentId: '   ' }), 'user-alice'), {
    ok: false,
    code: 'INVALID_INPUT',
  });
});

test('FormData file values are not accepted as string fields', async () => {
  const data = form();
  data.set('title', new Blob(['payload']), 'title.txt');
  const result = await submit(data, 'user-alice');
  assert.deepEqual(result, { ok: false, code: 'INVALID_INPUT' });
});

test('database rejects duplicate membership rows for the same user and organization', () => {
  assert.throws(
    () => db.prepare(
      'INSERT INTO member (id, organizationId, userId, role) VALUES (?, ?, ?, ?)',
    ).run('duplicate-membership', 'org-acme', 'user-bob', 'owner'),
    /UNIQUE constraint failed/,
  );
});

test('title longer than 120 characters is rejected before session lookup', async () => {
  let sessionLookupCalled = false;
  const result = await runUpdateDocumentCommand({
    formData: form({ title: 'x'.repeat(121) }),
    getCurrentUserId: async () => {
      sessionLookupCalled = true;
      return 'user-alice';
    },
    updateDocument: repository.updateDocumentForUser,
  });

  assert.deepEqual(result, { ok: false, code: 'INVALID_INPUT' });
  assert.equal(sessionLookupCalled, false);
});

test('title length uses Unicode code points rather than UTF-16 code units', async () => {
  const validTitle = '😀'.repeat(120);
  const accepted = await submit(form({ title: validTitle }), 'user-alice');
  assert.deepEqual(accepted, { ok: true });
  assert.equal(readTitle('doc-acme'), validTitle);

  const tooLong = await submit(form({ title: '😀'.repeat(121) }), 'user-alice');
  assert.deepEqual(tooLong, { ok: false, code: 'INVALID_INPUT' });
  assert.equal(readTitle('doc-acme'), validTitle);
});

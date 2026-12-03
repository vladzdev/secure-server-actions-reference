import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import { chromium } from 'playwright';

const { Pool } = pg;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseURL = process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:3000';
const databaseURL = process.env.DATABASE_URL;
if (!databaseURL) throw new Error('DATABASE_URL is required');

const controlPool = new Pool({ connectionString: databaseURL, application_name: 'validation-controller' });
const blockerPool = new Pool({ connectionString: databaseURL, application_name: 'validation-blocker' });
let server;
let stoppingServer = false;
let browser;
const contexts = [];
const created = { organizations: [], users: [], documents: [], members: [] };
const lockKey = [764231, 20261202];
const deleteLockKey = [764232, 20261203];
const roleLockKey = [764233, 20261204];

async function waitFor(label, predicate, timeoutMs = 20_000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      last = await predicate();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}; last value: ${String(last)}`);
}

async function waitForActivity(applicationName, queryPattern) {
  return waitFor(`${applicationName} query lock`, async () => {
    const result = await controlPool.query(
      `SELECT pid, query, wait_event_type, wait_event
       FROM pg_stat_activity
       WHERE application_name = $1
         AND wait_event_type = 'Lock'
         AND query ILIKE $2
       LIMIT 1`,
      [applicationName, queryPattern],
    );
    if (result.rows[0]) {
      process.stdout.write(
        `[e2e] observed ${applicationName} waiting for a lock: ${result.rows[0].query}\\n`,
      );
      return result.rows[0];
    }
    return null;
  });
}

async function startServer() {
  const nextBin = path.join(root, 'node_modules', '.bin', 'next');
  server = spawn(nextBin, ['start', '-H', '127.0.0.1', '-p', '3000'], {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
  });
  server.on('exit', (code, signal) => {
    if (stoppingServer && (signal === 'SIGTERM' || code === 143)) return;
    if (code && code !== 0) process.stderr.write(`next start exited with ${code}\\n`);
  });
  await waitFor('Next.js HTTP server', async () => {
    const response = await fetch(baseURL);
    return response.ok;
  }, 60_000);
}

async function signUp(name) {
  const email = `${name.toLowerCase()}-${randomUUID()}@example.test`;
  const response = await fetch(`${baseURL}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: baseURL,
    },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ name, email, password: 'Test-Password-2026!' }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, `Better Auth signup failed: ${JSON.stringify(body)}`);
  assert.ok(body.user?.id, 'Better Auth must return the created user');
  created.users.push(body.user.id);

  const cookies = response.headers.getSetCookie();
  assert.ok(cookies.length > 0, 'Better Auth signup must set a session cookie');
  const cookieHeader = cookies.map((line) => line.split(';', 1)[0]).join('; ');
  const sessionResponse = await fetch(`${baseURL}/api/auth/get-session`, {
    headers: { cookie: cookieHeader },
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(sessionResponse.status, 200);
  const session = await sessionResponse.json();
  assert.equal(session.user.id, body.user.id, 'Better Auth session endpoint must resolve the signup user');

  const context = await browser.newContext();
  contexts.push(context);
  const playwrightCookies = cookies.map((line) => {
    const pair = line.split(';', 1)[0];
    const separator = pair.indexOf('=');
    return {
      name: pair.slice(0, separator),
      value: pair.slice(separator + 1),
      url: baseURL,
    };
  });
  await context.addCookies(playwrightCookies);
  const page = await context.newPage();
  await page.goto(baseURL, { waitUntil: 'networkidle' });
  return { userId: body.user.id, page, email, cookieHeader };
}

async function seedWorkspace(userId, role, suffix) {
  const organizationId = randomUUID();
  const documentId = randomUUID();
  const memberId = randomUUID();
  const now = new Date();
  await controlPool.query(
    `INSERT INTO "organization" (id, name, slug, created_at, metadata)
     VALUES ($1, $2, $3, $4, NULL)`,
    [organizationId, `Workspace ${suffix}`, `workspace-${suffix}-${organizationId.slice(0, 8)}`, now],
  );
  await controlPool.query(
    `INSERT INTO "member" (id, organization_id, user_id, role, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [memberId, organizationId, userId, role, now],
  );
  await controlPool.query(
    `INSERT INTO documents (id, "organizationId", title, "updatedAt")
     VALUES ($1, $2, $3, $4)`,
    [documentId, organizationId, `Original ${suffix}`, now],
  );
  created.organizations.push(organizationId);
  created.members.push(memberId);
  created.documents.push(documentId);
  return { organizationId, documentId, memberId };
}

async function addMemberToWorkspace(userId, workspace, role) {
  const memberId = randomUUID();
  await controlPool.query(
    `INSERT INTO "member" (id, organization_id, user_id, role, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [memberId, workspace.organizationId, userId, role, new Date()],
  );
  created.members.push(memberId);
  return memberId;
}

async function removeMemberViaBetterAuth(owner, workspace, targetMemberId) {
  const response = await fetch(
    `${baseURL}/api/auth/organization/remove-member`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: baseURL,
        cookie: owner.cookieHeader,
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        memberIdOrEmail: targetMemberId,
        organizationId: workspace.organizationId,
      }),
    },
  );

  const body = await response.json();
  assert.equal(
    response.status,
    200,
    `Better Auth remove-member failed: ${JSON.stringify(body)}`,
  );
  return body;
}

async function updateMemberRoleViaBetterAuth(owner, workspace, memberId, role) {
  const response = await fetch(
    `${baseURL}/api/auth/organization/update-member-role`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: baseURL,
        cookie: owner.cookieHeader,
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        role,
        memberId,
        organizationId: workspace.organizationId,
      }),
    },
  );

  const body = await response.json();
  assert.equal(
    response.status,
    200,
    `Better Auth update-member-role failed: ${JSON.stringify(body)}`,
  );
  return body;
}

async function submit(page, workspace, title) {
  await page.locator('input[name="organizationId"]').fill(workspace.organizationId);
  await page.locator('input[name="documentId"]').fill(workspace.documentId);
  await page.locator('input[name="title"]').fill(title);

  const actionResponsePromise = page.waitForResponse(
    (response) => {
      const request = response.request();
      return request.method() === 'POST' && Boolean(request.headers()['next-action']);
    },
    { timeout: 30_000 },
  );

  await page.getByRole('button', { name: 'Update document' }).click({ timeout: 60_000 });
  const actionResponse = await actionResponsePromise;
  assert.equal(
    actionResponse.status(),
    200,
    `Server Action returned HTTP ${actionResponse.status()}: ${await actionResponse.text()}`,
  );
  await actionResponse.finished();
}

async function readTitle(documentId) {
  const result = await controlPool.query('SELECT title FROM documents WHERE id = $1', [documentId]);
  return result.rows[0]?.title ?? null;
}

async function testMembershipUniquenessConstraint() {
  const actor = await signUp('UniqueMembership');
  const workspace = await seedWorkspace(actor.userId, 'editor', 'unique-membership');

  await assert.rejects(
    controlPool.query(
      `INSERT INTO "member" (id, organization_id, user_id, role, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), workspace.organizationId, actor.userId, 'owner', new Date()],
    ),
    (error) => error?.code === '23505',
    'PostgreSQL must reject a second membership row for the same user and organization',
  );
}

async function testDatabaseTitleConstraint() {
  const actor = await signUp('TitleConstraint');
  const workspace = await seedWorkspace(actor.userId, 'editor', 'title-constraint');
  await assert.rejects(
    controlPool.query(
      `UPDATE documents SET title = $1 WHERE id = $2`,
      ['x'.repeat(121), workspace.documentId],
    ),
    (error) => error?.code === '23514',
    'PostgreSQL must reject a title longer than 120 characters',
  );
  assert.equal(await readTitle(workspace.documentId), 'Original title-constraint');
}

async function testDatabaseUnicodeTitleBoundary() {
  const actor = await signUp('UnicodeTitle');
  const workspace = await seedWorkspace(actor.userId, 'editor', 'unicode-title');
  const validTitle = '😀'.repeat(120);

  await controlPool.query(
    'UPDATE documents SET title = $1 WHERE id = $2',
    [validTitle, workspace.documentId],
  );
  assert.equal(await readTitle(workspace.documentId), validTitle);

  await assert.rejects(
    controlPool.query(
      'UPDATE documents SET title = $1 WHERE id = $2',
      ['😀'.repeat(121), workspace.documentId],
    ),
    (error) => error?.code === '23514',
    'PostgreSQL must reject 121 Unicode code points',
  );
  assert.equal(await readTitle(workspace.documentId), validTitle);
}

async function testBasicAuthorization() {
  const editor = await signUp('Editor');
  const editorWorkspace = await seedWorkspace(editor.userId, 'editor', 'editor');
  await submit(editor.page, editorWorkspace, 'Updated by editor');
  await editor.page.getByRole('status').waitFor({ state: 'visible' });
  await waitFor(
    'editor document update committed',
    async () => (await readTitle(editorWorkspace.documentId)) === 'Updated by editor',
  );
  assert.equal(await readTitle(editorWorkspace.documentId), 'Updated by editor');

  // An authenticated user cannot pair a foreign tenant ID with a foreign document.
  const foreignUser = await signUp('Foreign');
  const foreignWorkspace = await seedWorkspace(foreignUser.userId, 'owner', 'foreign');
  await submit(editor.page, foreignWorkspace, 'Cross-tenant overwrite');
  await editor.page.locator('p[role="alert"]').waitFor({ state: 'visible' });
  assert.equal(
    await editor.page.locator('p[role="alert"]').textContent(),
    'The document was not found or you do not have permission to update it.',
  );
  assert.equal(await readTitle(foreignWorkspace.documentId), 'Original foreign');

  const anonymousContext = await browser.newContext();
  contexts.push(anonymousContext);
  const anonymousPage = await anonymousContext.newPage();
  await anonymousPage.goto(baseURL, { waitUntil: 'networkidle' });
  await submit(anonymousPage, foreignWorkspace, 'Anonymous overwrite');
  await anonymousPage.locator('p[role="alert"]').waitFor({ state: 'visible' });
  assert.equal(
    await anonymousPage.locator('p[role="alert"]').textContent(),
    'Sign in before updating a document.',
  );
  assert.equal(await readTitle(foreignWorkspace.documentId), 'Original foreign');

  const viewer = await signUp('Viewer');
  const viewerWorkspace = await seedWorkspace(viewer.userId, 'member', 'viewer');
  await submit(viewer.page, viewerWorkspace, 'Viewer overwrite');
  await viewer.page.locator('p[role="alert"]').waitFor({ state: 'visible' });
  assert.equal(
    await viewer.page.locator('p[role="alert"]').textContent(),
    'The document was not found or you do not have permission to update it.',
  );
  assert.equal(await readTitle(viewerWorkspace.documentId), 'Original viewer');

  return { editorWorkspace, editor, foreignWorkspace, viewerWorkspace, viewer };
}

async function installUpdateGate() {
  await controlPool.query(`
    CREATE OR REPLACE FUNCTION validation_hold_document_update()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM pg_advisory_xact_lock(${lockKey[0]}, ${lockKey[1]});
      RETURN NEW;
    END;
    $$;
    DROP TRIGGER IF EXISTS validation_document_update_gate ON documents;
    CREATE TRIGGER validation_document_update_gate
      BEFORE UPDATE ON documents
      FOR EACH ROW EXECUTE FUNCTION validation_hold_document_update();
  `);
}

async function removeUpdateGate() {
  await controlPool.query('DROP TRIGGER IF EXISTS validation_document_update_gate ON documents');
  await controlPool.query('DROP FUNCTION IF EXISTS validation_hold_document_update()');
}

async function installDeleteGate() {
  await controlPool.query(`
    CREATE OR REPLACE FUNCTION validation_hold_member_delete()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM 1 FROM "member" WHERE id = OLD.id FOR UPDATE;
      PERFORM pg_advisory_xact_lock(${deleteLockKey[0]}, ${deleteLockKey[1]});
      RETURN OLD;
    END;
    $$;
    DROP TRIGGER IF EXISTS validation_member_delete_gate ON "member";
    CREATE TRIGGER validation_member_delete_gate
      BEFORE DELETE ON "member"
      FOR EACH ROW EXECUTE FUNCTION validation_hold_member_delete();
  `);
}
async function removeDeleteGate() {
  await controlPool.query('DROP TRIGGER IF EXISTS validation_member_delete_gate ON "member"');
  await controlPool.query('DROP FUNCTION IF EXISTS validation_hold_member_delete()');
}

async function installRoleUpdateGate() {
  await controlPool.query(`
    CREATE OR REPLACE FUNCTION validation_hold_member_role_update()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM 1 FROM "member" WHERE id = OLD.id FOR UPDATE;
      PERFORM pg_advisory_xact_lock(${roleLockKey[0]}, ${roleLockKey[1]});
      RETURN NEW;
    END;
    $$;
    DROP TRIGGER IF EXISTS validation_member_role_update_gate ON "member";
    CREATE TRIGGER validation_member_role_update_gate
      BEFORE UPDATE ON "member"
      FOR EACH ROW EXECUTE FUNCTION validation_hold_member_role_update();
  `);
}
async function removeRoleUpdateGate() {
  await controlPool.query('DROP TRIGGER IF EXISTS validation_member_role_update_gate ON "member"');
  await controlPool.query('DROP FUNCTION IF EXISTS validation_hold_member_role_update()');
}

async function testMutationWinsBeforeRevocation() {
  process.stdout.write('[e2e] starting update-first revocation ordering\\n');
  const actor = await signUp('LockWinner');
  const workspace = await seedWorkspace(actor.userId, 'editor', 'lock-winner');
  const owner = await signUp('LockWinnerOwner');
  await addMemberToWorkspace(owner.userId, workspace, 'owner');
  await installUpdateGate();

  const blocker = await blockerPool.connect();
  let blockerLockHeld = false;
  let actionPromise;
  let revokePromise;
  try {
    await blocker.query('SELECT pg_advisory_lock($1, $2)', lockKey);
    blockerLockHeld = true;

    actionPromise = submit(actor.page, workspace, 'Committed before revoke');
    await waitForActivity('server-actions-reference', '%UPDATE%documents%');

    revokePromise = removeMemberViaBetterAuth(owner, workspace, workspace.memberId);
    await waitForActivity('server-actions-reference', '%DELETE%member%');

    const unlockResult = await blocker.query(
      'SELECT pg_advisory_unlock($1, $2) AS unlocked',
      lockKey,
    );
    blockerLockHeld = false;
    assert.equal(unlockResult.rows[0].unlocked, true);

    await actionPromise;
    await revokePromise;
    process.stdout.write('[e2e] update-first ordering completed\\n');
    assert.equal(await readTitle(workspace.documentId), 'Committed before revoke');
    const membership = await controlPool.query(
      'SELECT 1 FROM "member" WHERE id = $1',
      [workspace.memberId],
    );
    assert.equal(membership.rowCount, 0);
  } finally {
    if (blockerLockHeld) {
      try { await blocker.query('SELECT pg_advisory_unlock($1, $2)', lockKey); } catch {}
    }
    await Promise.allSettled([actionPromise, revokePromise].filter(Boolean));
    blocker.release();
    await removeUpdateGate();
  }
}

async function testRevocationWinsBeforeMutation() {
  process.stdout.write('[e2e] starting revocation-first ordering\\n');
  const actor = await signUp('LockLoser');
  const workspace = await seedWorkspace(actor.userId, 'editor', 'lock-loser');
  const owner = await signUp('LockLoserOwner');
  await addMemberToWorkspace(owner.userId, workspace, 'owner');
  await installDeleteGate();

  const blocker = await blockerPool.connect();
  let blockerLockHeld = false;
  let actionPromise;
  let revokePromise;
  try {
    await blocker.query('SELECT pg_advisory_lock($1, $2)', deleteLockKey);
    blockerLockHeld = true;

    revokePromise = removeMemberViaBetterAuth(owner, workspace, workspace.memberId);
    await waitForActivity('server-actions-reference', '%DELETE%member%');

    actionPromise = submit(actor.page, workspace, 'Must not be written');
    await waitForActivity('server-actions-reference', '%FOR UPDATE%');

    const unlockResult = await blocker.query(
      'SELECT pg_advisory_unlock($1, $2) AS unlocked',
      deleteLockKey,
    );
    blockerLockHeld = false;
    assert.equal(unlockResult.rows[0].unlocked, true);

    await revokePromise;
    await actionPromise;
    process.stdout.write('[e2e] revocation-first ordering completed\\n');
    assert.equal(await readTitle(workspace.documentId), 'Original lock-loser');
    const membership = await controlPool.query(
      'SELECT 1 FROM "member" WHERE id = $1',
      [workspace.memberId],
    );
    assert.equal(membership.rowCount, 0);
  } finally {
    if (blockerLockHeld) {
      try { await blocker.query('SELECT pg_advisory_unlock($1, $2)', deleteLockKey); } catch {}
    }
    await Promise.allSettled([revokePromise, actionPromise].filter(Boolean));
    blocker.release();
    await removeDeleteGate();
  }
}

async function readMemberRole(memberId) {
  const result = await controlPool.query(
    'SELECT role FROM "member" WHERE id = $1',
    [memberId],
  );
  return result.rows[0]?.role ?? null;
}

async function testMutationWinsBeforeRoleChange() {
  process.stdout.write('[e2e] starting update-first role-change ordering\\n');
  const actor = await signUp('RoleWriteWinner');
  const workspace = await seedWorkspace(actor.userId, 'editor', 'role-write-winner');
  const owner = await signUp('RoleWriteOwner');
  await addMemberToWorkspace(owner.userId, workspace, 'owner');
  await installUpdateGate();

  const blocker = await blockerPool.connect();
  let blockerLockHeld = false;
  let actionPromise;
  let roleChangePromise;
  try {
    await blocker.query('SELECT pg_advisory_lock($1, $2)', lockKey);
    blockerLockHeld = true;

    actionPromise = submit(actor.page, workspace, 'Committed before role change');
    await waitForActivity('server-actions-reference', '%UPDATE%documents%');

    roleChangePromise = updateMemberRoleViaBetterAuth(
      owner,
      workspace,
      workspace.memberId,
      'member',
    );
    await waitForActivity('server-actions-reference', '%UPDATE%member%');

    const unlockResult = await blocker.query(
      'SELECT pg_advisory_unlock($1, $2) AS unlocked',
      lockKey,
    );
    blockerLockHeld = false;
    assert.equal(unlockResult.rows[0].unlocked, true);

    await actionPromise;
    await roleChangePromise;
    process.stdout.write('[e2e] update-first role-change ordering completed\\n');
    assert.equal(await readTitle(workspace.documentId), 'Committed before role change');
    assert.equal(await readMemberRole(workspace.memberId), 'member');
  } finally {
    if (blockerLockHeld) {
      try { await blocker.query('SELECT pg_advisory_unlock($1, $2)', lockKey); } catch {}
    }
    await Promise.allSettled([actionPromise, roleChangePromise].filter(Boolean));
    blocker.release();
    await removeUpdateGate();
  }
}

async function testRoleChangeWinsBeforeMutation() {
  process.stdout.write('[e2e] starting role-change-first ordering\\n');
  const actor = await signUp('RoleChangeWinner');
  const workspace = await seedWorkspace(actor.userId, 'editor', 'role-change-winner');
  const owner = await signUp('RoleChangeOwner');
  await addMemberToWorkspace(owner.userId, workspace, 'owner');
  await installRoleUpdateGate();

  const blocker = await blockerPool.connect();
  let blockerLockHeld = false;
  let actionPromise;
  let roleChangePromise;
  try {
    await blocker.query('SELECT pg_advisory_lock($1, $2)', roleLockKey);
    blockerLockHeld = true;

    roleChangePromise = updateMemberRoleViaBetterAuth(
      owner,
      workspace,
      workspace.memberId,
      'member',
    );
    await waitForActivity('server-actions-reference', '%UPDATE%member%');

    actionPromise = submit(actor.page, workspace, 'Must not be written after role change');
    await waitForActivity('server-actions-reference', '%FOR UPDATE%');

    const unlockResult = await blocker.query(
      'SELECT pg_advisory_unlock($1, $2) AS unlocked',
      roleLockKey,
    );
    blockerLockHeld = false;
    assert.equal(unlockResult.rows[0].unlocked, true);

    await roleChangePromise;
    await actionPromise;
    process.stdout.write('[e2e] role-change-first ordering completed\\n');
    assert.equal(await readTitle(workspace.documentId), 'Original role-change-winner');
    assert.equal(await readMemberRole(workspace.memberId), 'member');
  } finally {
    if (blockerLockHeld) {
      try { await blocker.query('SELECT pg_advisory_unlock($1, $2)', roleLockKey); } catch {}
    }
    await Promise.allSettled([roleChangePromise, actionPromise].filter(Boolean));
    blocker.release();
    await removeRoleUpdateGate();
  }
}

async function cleanup() {
  try { await removeUpdateGate(); } catch {}
  try { await removeDeleteGate(); } catch {}
  try { await removeRoleUpdateGate(); } catch {}
  if (created.members.length) await controlPool.query('DELETE FROM "member" WHERE id = ANY($1::text[])', [created.members]);
  if (created.documents.length) await controlPool.query('DELETE FROM documents WHERE id = ANY($1::text[])', [created.documents]);
  if (created.organizations.length) await controlPool.query('DELETE FROM "organization" WHERE id = ANY($1::text[])', [created.organizations]);
  if (created.users.length) await controlPool.query('DELETE FROM "user" WHERE id = ANY($1::text[])', [created.users]);
  for (const context of contexts) await context.close();
  await browser?.close();
  if (server && !server.killed) {
    stoppingServer = true;
    server.kill('SIGTERM');
  }
  await Promise.all([controlPool.end(), blockerPool.end()]);
}

let report;
try {
  browser = await chromium.launch({ headless: true });
  await startServer();
  process.stdout.write('[e2e] Next.js is ready; running Better Auth and database scenarios\\n');
  await testMembershipUniquenessConstraint();
  await testDatabaseTitleConstraint();
  await testDatabaseUnicodeTitleBoundary();
  await testBasicAuthorization();
  await testMutationWinsBeforeRevocation();
  await testRevocationWinsBeforeMutation();
  await testMutationWinsBeforeRoleChange();
  await testRoleChangeWinsBeforeMutation();
  report = {
    status: 'passed',
    checks: [
      'Better Auth email signup and session endpoint through the running Next.js server',
      'Better Auth organization.removeMember endpoint deletes the selected membership',
      'Authenticated editor can update a document in their organization',
      'Cross-tenant document mutation is rejected',
      'Read-only member cannot update a document',
      'The form reports success after an allowed update',
      'Cross-tenant and read-only denials share the same public message',
      'PostgreSQL rejects duplicate membership rows for the same user and organization',
      'PostgreSQL enforces the document title length check',
      'PostgreSQL title constraint counts Unicode code points consistently',
      'SELECT FOR UPDATE holds the membership row while an update is in flight',
      'Better Auth member removal waits until an authorized document update commits',
      'A committed Better Auth member removal is observed before a later mutation',
      'Better Auth updateMemberRole waits until an authorized document update commits',
      'A committed Better Auth role change is observed before a later mutation',
      'Anonymous Server Action requests are rejected through the running Next.js app',
    ],
    users: created.users.length,
    postgres: (await controlPool.query('SHOW server_version')).rows[0].server_version,
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} catch (error) {
  report = { status: 'failed', error: error instanceof Error ? error.stack : String(error) };
  throw error;
} finally {
  try { await cleanup(); } finally {
    if (report) await writeFile(path.join(root, 'validation-results.json'), JSON.stringify(report, null, 2) + '\n');
  }
}

export function seedScenario(db) {
  db.prepare('INSERT INTO organization (id, name) VALUES (?, ?)').run('org-acme', 'Acme');
  db.prepare('INSERT INTO organization (id, name) VALUES (?, ?)').run('org-globex', 'Globex');

  const insertMember = db.prepare(
    'INSERT INTO member (id, organizationId, userId, role) VALUES (?, ?, ?, ?)',
  );
  insertMember.run('m-alice-acme', 'org-acme', 'user-alice', 'owner');
  insertMember.run('m-alice-globex', 'org-globex', 'user-alice', 'member');
  insertMember.run('m-bob-acme', 'org-acme', 'user-bob', 'editor');
  insertMember.run('m-carol-acme', 'org-acme', 'user-carol', 'member');
  insertMember.run('m-dave-acme', 'org-acme', 'user-dave', 'member, editor');
  insertMember.run('m-erin-acme', 'org-acme', 'user-erin', 'editorial');

  const insertDocument = db.prepare(
    'INSERT INTO documents (id, organizationId, title) VALUES (?, ?, ?)',
  );
  insertDocument.run('doc-acme', 'org-acme', 'Acme original');
  insertDocument.run('doc-globex', 'org-globex', 'Globex original');
}

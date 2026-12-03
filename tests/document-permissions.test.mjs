import test from 'node:test';
import assert from 'node:assert/strict';

import { hasDocumentPermission } from '../src/lib/auth/document-permissions.mjs';

test('owner and admin can update and delete documents', () => {
  for (const role of ['owner', 'admin']) {
    assert.equal(hasDocumentPermission(role, 'update'), true);
    assert.equal(hasDocumentPermission(role, 'delete'), true);
  }
});

test('editor can update but cannot delete documents', () => {
  assert.equal(hasDocumentPermission('editor', 'update'), true);
  assert.equal(hasDocumentPermission('editor', 'delete'), false);
});

test('member can read but cannot update or delete documents', () => {
  assert.equal(hasDocumentPermission('member', 'read'), true);
  assert.equal(hasDocumentPermission('member', 'update'), false);
  assert.equal(hasDocumentPermission('member', 'delete'), false);
});

test('roles are parsed as exact comma-separated tokens', () => {
  assert.equal(hasDocumentPermission('member, editor', 'update'), true);
  assert.equal(hasDocumentPermission('editorial', 'update'), false);
  assert.equal(hasDocumentPermission('member,custom-editor', 'update'), false);
});

test('unknown, empty, and null role values deny by default', () => {
  for (const value of [null, undefined, '', 'unknown', [], ['unknown']]) {
    assert.equal(hasDocumentPermission(value, 'update'), false);
  }
});

test('prototype property names never grant permissions or throw', () => {
  for (const role of ['constructor', 'toString', 'valueOf', '__proto__']) {
    assert.doesNotThrow(() => hasDocumentPermission(role, 'update'));
    assert.equal(hasDocumentPermission(role, 'update'), false);
  }
});

test('malformed role arrays fail closed', () => {
  assert.equal(hasDocumentPermission([null, 42, 'member'], 'update'), false);
  assert.equal(hasDocumentPermission([null, 42, 'editor'], 'update'), true);
});

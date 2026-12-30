import assert from 'node:assert/strict';
import test from 'node:test';
import { hasDirectPersonalLink } from './personalRosterLink.ts';
import { getCachedPersonalStudentOptions, rememberPersonalStudents } from './personalStudentsCache.ts';

test('accepts a consistent link by identifier, reference or legacy map', () => {
  assert.equal(hasDirectPersonalLink({ personalAccountId: 'owner' }, 'owner'), true);
  assert.equal(hasDirectPersonalLink({ personalAccount: { path: 'users/owner' } }, 'owner'), true);
  assert.equal(hasDirectPersonalLink({ personalAccount: { id: 'owner' } }, 'owner'), true);
  assert.equal(hasDirectPersonalLink({ personalAccountId: 'owner', personalAccount: { id: 'owner', path: 'users/owner' } }, 'owner'), true);
});

test('does not confirm incomplete or conflicting roster links', () => {
  assert.equal(hasDirectPersonalLink({ codigoPersonal: 123, personalAccount: 'users/owner' }, 'owner'), false);
  assert.equal(hasDirectPersonalLink({ personalAccountId: 'owner', personalAccount: { id: 'previous' } }, 'owner'), false);
  assert.equal(hasDirectPersonalLink({ personalAccountId: 'previous', personalAccount: { path: 'users/owner' } }, 'owner'), false);
  assert.equal(hasDirectPersonalLink({ personalAccount: { id: 'owner', path: 'users/previous' } }, 'owner'), false);
  assert.equal(hasDirectPersonalLink({ personalAccountId: 'owner', personalAccount: 'users/previous' }, 'owner'), false);
});

test('ignores roster caches saved before validation while retaining freshly verified options', (context) => {
  const key = 'mhpersonal:student-options';
  const storage = new Map([[key, JSON.stringify({ uid: 'owner', roster: [{ id: 'stale', nome: 'Cache antigo' }] })]]);
  globalThis.window = { sessionStorage: { getItem: (name) => storage.get(name), setItem: (name, value) => storage.set(name, value) } };
  context.after(() => { delete globalThis.window; });

  assert.equal(getCachedPersonalStudentOptions('owner'), null);
  rememberPersonalStudents('owner', [{ id: 'confirmed', nome: 'Aluno', vinculoDireto: true }]);
  assert.equal(getCachedPersonalStudentOptions('owner')[0].id, 'confirmed');
  assert.equal(getCachedPersonalStudentOptions('different-owner'), null);
});

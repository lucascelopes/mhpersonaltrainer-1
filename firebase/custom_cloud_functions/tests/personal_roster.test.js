const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function loadRoster(profiles) {
  const profileDoc = (id) => ({
    id,
    path: `users/${id}`,
    collection: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }),
    get: async () => ({ exists: Boolean(profiles[id]), data: () => profiles[id] }),
  });
  const users = {
    doc: profileDoc,
    where(field, operator, value) {
      const docs = Object.entries(profiles).filter(([, profile]) => {
        const actual = field.split('.').reduce((data, key) => data?.[key], profile);
        if (operator === 'in') return value.includes(actual);
        return field === 'personalAccount' ? actual?.reference === value.path : actual === value;
      }).map(([id, profile]) => ({ id, data: () => profile }));
      return { limit: () => ({ get: async () => ({ docs, size: docs.length }) }) };
    },
  };
  const db = {
    collection: (name) => name === 'users'
      ? users
      : { where: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }) },
  };
  const requireFromModule = {
    'node:crypto': require('node:crypto'),
    'firebase-functions/v1': { region: () => ({ https: { onCall: (handler) => handler } }) },
    'firebase-admin/auth': {},
    'firebase-admin/firestore': { getFirestore: () => db },
    './profile_role': require('../profile_role'),
  };
  const filename = require.resolve('../personal_invites');
  const sandbox = { exports: {}, require: (name) => requireFromModule[name] };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
  return () => sandbox.exports.listPersonalStudents({}, { auth: { uid: 'qa-personal' } });
}

test('lists a directly linked student without requiring an invitation code', async () => {
  const list = loadRoster({
    'qa-personal': { accountType: 'personal' },
    'qa-student': { accountType: 'aluno', personalAccountId: 'qa-personal' },
  });
  assert.deepEqual(Array.from(await list(), ({ id, personalId }) => [id, personalId]), [['qa-student', 'qa-personal']]);
});

test('deduplicates confirmed links and preserves pending invitations without conflicting links', async () => {
  const list = loadRoster({
    'qa-personal': { accountType: 'personal', codigoPersonal: 77123 },
    'qa-confirmed': { accountType: 'aluno', personalAccountId: 'qa-personal', codigoPersonal: 77123 },
    'qa-reference': { accountType: 'aluno', personalAccount: { reference: 'users/qa-personal', id: 'qa-personal', path: 'users/qa-personal' } },
    'qa-pending': { accountType: 'aluno', codigoPersonal: '77123' },
    'qa-conflicting': { accountType: 'aluno', codigoPersonal: 77123, personalAccountId: 'qa-personal', personalAccount: { id: 'qa-other' } },
    'qa-other-text-link': { accountType: 'aluno', codigoPersonal: 77123, personalAccount: 'users/qa-other' },
  });
  const roster = new Map(Array.from(await list(), ({ id, personalId }) => [id, personalId]));
  assert.deepEqual(roster, new Map([
    ['qa-confirmed', 'qa-personal'],
    ['qa-pending', null],
    ['qa-reference', 'qa-personal'],
  ]));
});

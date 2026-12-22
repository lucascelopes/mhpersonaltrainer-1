const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const functions = require('firebase-functions/v1');
const { classifyPersonalProfile } = require('../profile_role');

const filename = require.resolve('../web_subscription_checkout');
const source = fs.readFileSync(filename, 'utf8');
const userId = 'qa-plan-user';

function fakeCheckout(profile, latestProfile = profile) {
  const planAttempts = [];
  const stripeCalls = { prices: [], create: [], retrieve: [] };
  const sessions = new Map();
  let savedAttempt;
  const profileRef = { get: async () => ({ data: () => profile }) };
  const attemptRef = {};
  const db = {
    doc(path) {
      if (path === 'users/' + userId) return profileRef;
      assert.equal(path, 'web_subscription_checkout/' + userId);
      return attemptRef;
    },
    collection(name) {
      assert.equal(name, 'web_subscription_checkout');
      return { doc: () => ({ id: 'qa-attempt' }) };
    },
    runTransaction: async (operation) => operation({
      get: async (ref) => ({ data: () => ref === profileRef ? latestProfile : savedAttempt }),
      set(ref, attempt) {
        assert.equal(ref, attemptRef);
        planAttempts.push(attempt.plan);
        savedAttempt = { ...attempt };
      },
      update(ref, fields) {
        assert.equal(ref, attemptRef);
        Object.assign(savedAttempt, fields);
      },
    }),
  };
  const stripe = {
    prices: {
      retrieve: async (id) => {
        stripeCalls.prices.push(id);
        const amount = { price_student: 2499, price_personal: 3000 }[id];
        assert.ok(amount);
        return { active: true, currency: 'brl', unit_amount: amount,
          recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' } };
      },
    },
    customers: {
      list: async () => ({ data: [] }),
      create: async ({ metadata }) => {
        assert.equal(metadata.userId, userId);
        return { id: 'cus_qa_checkout' };
      },
    },
    checkout: {
      sessions: {
        create: async (input, options) => {
          stripeCalls.create.push({ input, options });
          const session = { id: 'cs_qa_checkout', status: 'open', url: 'https://checkout.stripe.com/qa-fixture' };
          sessions.set(session.id, session);
          return session;
        },
        retrieve: async (id) => {
          stripeCalls.retrieve.push(id);
          return sessions.get(id);
        },
      },
    },
  };
  const dependencies = {
    'firebase-functions/v1': functions,
    'firebase-admin/auth': {
      getAuth: () => ({ verifyIdToken: async () => ({ uid: userId, email: 'qa@example.test', email_verified: true }) }),
    },
    'firebase-admin/firestore': { getFirestore: () => db },
    './billing_client': { createBillingClient: () => stripe },
    './profile_role': { classifyPersonalProfile },
  };
  const sandbox = {
    exports: {},
    require: (name) => {
      assert.ok(Object.hasOwn(dependencies, name), name);
      return dependencies[name];
    },
    process: { env: { STRIPE_PRICE_ID_ALUNO_MENSAL: 'price_student', STRIPE_PRICE_ID_MENSAL: 'price_personal' } },
    console,
  };
  vm.runInNewContext(source, sandbox, { filename });
  return {
    planAttempts, stripeCalls,
    choose: (plan) => sandbox.exports.createWebSubscriptionCheckout.run({ plan }, {
      auth: { uid: userId },
      rawRequest: { get: () => 'Bearer local-test-token' },
    }),
  };
}

const legacyStudent = { professorAccount: true, objetivoNoApp: 'Treinar força', peso: 70 };

test('opens the student plan for a legacy student and resumes the same checkout', async () => {
  const { choose, stripeCalls, planAttempts } = fakeCheckout(legacyStudent);
  const first = await choose('aluno-mensal');
  assert.equal(first.url, 'https://checkout.stripe.com/qa-fixture');
  assert.equal((await choose('aluno-mensal')).url, first.url);
  assert.deepEqual(planAttempts, ['aluno-mensal']);
  assert.deepEqual(stripeCalls.prices, ['price_student', 'price_student']);
  assert.equal(stripeCalls.create.length, 1);
  assert.equal(stripeCalls.create[0].input.line_items[0].price, 'price_student');
  assert.deepEqual(stripeCalls.retrieve, ['cs_qa_checkout']);
});

test('opens the professional plan for a personal who also records training preferences', async () => {
  const { choose, stripeCalls } = fakeCheckout({ accountType: ' Personal ', equipamento: 'Halteres' });
  await choose('mensal');
  assert.equal(stripeCalls.create[0].input.line_items[0].price, 'price_personal');
});

test('administrative and suspended accounts receive no checkout', async () => {
  for (const profile of [{ admin: true }, { accountType: 'admin' }, { acessoSuspenso: true }]) {
    const { choose, stripeCalls, planAttempts } = fakeCheckout(profile);
    await assert.rejects(choose('aluno-mensal'), { code: 'permission-denied' });
    assert.deepEqual(stripeCalls.prices, []);
    assert.deepEqual(planAttempts, []);
  }
});

test('checks eligibility again if the profile changes while preparing checkout', async () => {
  const { choose, stripeCalls, planAttempts } = fakeCheckout({ accountType: 'personal' }, legacyStudent);
  await assert.rejects(choose('mensal'), { code: 'failed-precondition' });
  assert.deepEqual(planAttempts, []);
  assert.deepEqual(stripeCalls.create, []);
});

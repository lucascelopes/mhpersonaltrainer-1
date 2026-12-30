const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function loadStatus({ profile, secret, retrieve }) {
  const dependencies = {
    'firebase-functions/v1': { region: () => ({ https: { onRequest: (handler) => handler } }) },
    cors: () => (_req, _res, next) => next(),
    'firebase-admin': {
      apps: [{}],
      firestore: () => ({
        doc(path) {
          assert.equal(path, 'users/qa-personal');
          return { get: async () => ({ exists: Boolean(profile), data: () => profile }) };
        },
      }),
    },
    stripe: class Stripe {
      constructor() {
        assert.ok(retrieve, 'An unconnected profile must not initialize Stripe');
        this.accounts = { retrieve };
      }
    },
    './runtime_config': { getConfigValue: () => '' },
  };
  const filename = require.resolve('../stripe_connect_status');
  const sandbox = { exports: {}, require: (name) => dependencies[name], process: { env: { STRIPE_SECRET_KEY: secret } } };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
  return (body) => new Promise((resolve) => {
    sandbox.exports.stripeConnectStatus({ method: 'POST', body }, {
      status(code) {
        return { json: (result) => resolve({ code, ...result }) };
      },
    });
  });
}

test('returns a disconnected state for a personal without a Stripe account', async () => {
  const status = loadStatus({ profile: { accountType: 'personal' } });
  assert.deepEqual(await status({ userId: 'qa-personal' }), {
    code: 200,
    accountId: null,
    chargesEnabled: false,
    payoutsEnabled: false,
    detailsSubmitted: false,
  });
  assert.equal((await status({})).code, 400);
});

test('still retrieves the Stripe status of an existing legacy account', async () => {
  const status = loadStatus({
    profile: { stripe_account_id: 'acct_test' },
    secret: 'local-test-secret',
    retrieve: async (accountId) => {
      assert.equal(accountId, 'acct_test');
      return { id: accountId, charges_enabled: true, payouts_enabled: true, details_submitted: true };
    },
  });
  assert.deepEqual(await status({ userId: 'qa-personal' }), {
    code: 200,
    accountId: 'acct_test',
    chargesEnabled: true,
    payoutsEnabled: true,
    detailsSubmitted: true,
    requirements: null,
  });
});

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function billingFixture() {
  const calls = { portal: [], renewals: [] };
  const customer = { id: 'cus_QaCustomer', email: 'qa@example.test' };
  const subscription = { id: 'sub_QaSubscription', customer: customer.id, status: 'active', cancel_at_period_end: false };
  const admin = {
    apps: [{}],
    auth: () => ({ verifyIdToken: async (token, checkRevoked) => {
      assert.equal(token, 'qa-token');
      assert.equal(checkRevoked, true);
      return { uid: 'qa-user', email: customer.email, email_verified: true };
    } }),
    firestore: () => ({ doc: (path) => {
      assert.equal(path, 'users/qa-user');
      return { get: async () => ({ data: () => ({ stripeCustomerId: customer.id, subscriptionId: subscription.id }) }) };
    } }),
  };
  const stripe = {
    customers: { retrieve: async (id) => {
      assert.equal(id, customer.id);
      return customer;
    } },
    billingPortal: { sessions: { create: async (data) => {
      calls.portal.push(data);
      return { url: 'https://billing.stripe.com/p/session/qa' };
    } } },
    subscriptions: {
      retrieve: async (id) => {
        assert.equal(id, subscription.id);
        return subscription;
      },
      update: async (id, change) => {
        assert.equal(id, subscription.id);
        calls.renewals.push(change);
        Object.assign(subscription, change);
        return subscription;
      },
    },
  };

  const filename = require.resolve('../cancel_subscription.js');
  const dependencies = {
    'firebase-functions/v1': { region: () => ({ runWith: () => ({ https: { onRequest: (handler) => handler } }) }) },
    cors: () => (_request, _response, next) => next(),
    'firebase-admin': admin,
    './billing_client': { createBillingClient: () => stripe },
  };
  const sandbox = { exports: {}, require: (name) => dependencies[name], console };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
  const post = (body, authorization = 'Bearer qa-token') => new Promise((resolve, reject) => {
    const request = { method: 'POST', body, get: (name) => name === 'Authorization' ? authorization : undefined };
    const response = { status: (status) => ({ json: (payload) => resolve({ status, payload }) }) };
    Promise.resolve(sandbox.exports.cancelSubscription(request, response)).catch(reject);
  });
  return { calls, post };
}

test('opens the Stripe billing portal for the signed-in customer without changing renewal', async () => {
  const { calls, post } = billingFixture();
  const unauthenticated = await post({ action: 'portal' }, '');
  assert.equal(unauthenticated.status, 401);
  assert.equal(calls.portal.length, 0);

  const result = await post({ action: 'portal' });
  assert.equal(result.status, 200);
  assert.equal(result.payload.url, 'https://billing.stripe.com/p/session/qa');
  assert.equal(calls.portal.length, 1);
  assert.equal(calls.portal[0].customer, 'cus_QaCustomer');
  assert.equal(calls.portal[0].return_url, 'https://mhpersonaltrainer.com.br/profile/subscription');
  assert.equal(calls.renewals.length, 0);
});

test('disables renewal only once when the same cancellation request is repeated', async () => {
  const { calls, post } = billingFixture();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await post({ subscriptionId: 'sub_QaSubscription' });
    assert.equal(result.status, 200);
    assert.equal(result.payload.cancelAtPeriodEnd, true);
  }
  assert.equal(calls.renewals.length, 1);
  assert.equal(calls.renewals[0].cancel_at_period_end, true);
  assert.equal(calls.portal.length, 0);
});

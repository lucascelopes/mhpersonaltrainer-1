const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { FieldValue } = require('firebase-admin/firestore');
const Stripe = require('stripe');

const signingSecret = 'local-test-webhook-secret';

function webhook(stripe, db) {
  const dependencies = {
    'firebase-functions/v1': { region: () => ({ runWith: () => ({ https: { onRequest: (handler) => handler } }) }) },
    'firebase-admin/app': { getApps: () => [{}] },
    'firebase-admin/firestore': { FieldValue, getFirestore: () => db },
    './runtime_config': { getConfigValue: () => '' },
    './billing_client': { createBillingClient: () => stripe },
    './web_subscription_checkout': { WEB_SUBSCRIPTION_SOURCE: 'mh_web_subscription', NATIVE_SUBSCRIPTION_SOURCE: 'mh_native_subscription' },
  };
  const filename = require.resolve('../stripe_webhook.js');
  const sandbox = {
    exports: {},
    require: (name) => dependencies[name],
    process: { env: { STRIPE_WEBHOOK_SECRET: signingSecret } },
    console,
  };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });

  return async (type, object) => {
    const payload = JSON.stringify({
      id: 'evt_test_' + type,
      type,
      data: { object },
    });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret });
    await sandbox.exports.stripeWebhook(
      { method: 'POST', rawBody: Buffer.from(payload), headers: { 'stripe-signature': signature } },
      { status(code) {
        assert.equal(code, 200);
        return { json: (body) => assert.equal(body.received, true) };
      } },
    );
  };
}

test('records a delayed invoice payment once, after the session, amount and currency match', async () => {
  const stripe = new Stripe('local-test-api-key');
  const payments = [];
  const events = [];
  const payment = { Pago: false, valorDaCombranca: '120,50', stripe_session_id: 'cs_test_invoice' };
  const db = {
    doc(path) {
      assert.equal(path, 'users/test-student/pagamentos/test-invoice');
      return { path };
    },
    async runTransaction(write) {
      return write({
        get: async () => ({ data: () => ({ ...payment }) }),
        update: (_ref, value) => {
          payments.push(value);
          Object.assign(payment, value);
        },
      });
    },
    collection(name) {
      assert.equal(name, 'payment_webhook_events');
      return { doc: () => ({ set: async (value) => events.push(value) }) };
    },
  };
  const send = webhook(stripe, db);
  const sendEvent = (type, paymentStatus, checkout = {}) => send(type, {
    id: 'cs_test_invoice',
    mode: 'payment',
    payment_status: paymentStatus,
    metadata: { studentId: 'test-student', paymentId: 'test-invoice' },
    amount_total: 12050,
    currency: 'brl',
    ...checkout,
  });

  await sendEvent('checkout.session.completed', 'unpaid');
  await sendEvent('checkout.session.completed', 'no_payment_required', { amount_total: 0 });
  await sendEvent('checkout.session.async_payment_succeeded', 'paid', { amount_total: 11950 });
  await sendEvent('checkout.session.async_payment_succeeded', 'paid', { currency: 'usd' });
  await sendEvent('checkout.session.async_payment_succeeded', 'paid', { id: 'cs_test_different' });
  assert.equal(payments.length, 0);
  await sendEvent('checkout.session.async_payment_succeeded', 'paid');
  await sendEvent('checkout.session.async_payment_succeeded', 'paid');
  assert.equal(payments.length, 1);
  assert.equal(payments[0].Pago, true);
  assert.equal(payments[0].stripeSessionId, 'cs_test_invoice');
  assert.ok(payments[0].updatedAt.isEqual(FieldValue.serverTimestamp()));
  assert.deepEqual(events.filter((event) => event.status === 'needs_review').map((event) => event.details), [
    'invoice_amount_mismatch', 'invoice_amount_mismatch', 'invoice_session_mismatch',
  ]);
  assert.equal(events.filter((event) => event.status === 'processed').length, 4);
});

test('activates the web subscription after settlement and removes access after cancellation', async () => {
  const stripe = new Stripe('local-test-api-key');
  const metadata = { source: 'mh_web_subscription', userId: 'test-student', attemptId: 'test-attempt' };
  const subscription = {
    id: 'sub_test_web',
    customer: 'cus_test_web',
    status: 'active',
    metadata,
    items: { data: [{ price: { id: 'price_test_web', unit_amount: 2499, currency: 'brl' } }] },
  };
  stripe.subscriptions.retrieve = async (id) => {
    assert.equal(id, subscription.id);
    return subscription;
  };
  const profile = { assinatura: false };
  const updates = [];
  const documents = {
    'users/test-student': profile,
    'web_subscription_checkout/test-student': {
      id: metadata.attemptId,
      sessionId: 'cs_test_web',
      priceId: 'price_test_web',
    },
  };
  const send = webhook(stripe, {
    doc(path) {
      assert.ok(Object.hasOwn(documents, path), path);
      return path;
    },
    async runTransaction(write) {
      await write({
        get: async (path) => ({ data: () => ({ ...documents[path] }) }),
        update: (path, fields) => {
          assert.equal(path, 'users/test-student');
          updates.push(fields);
          Object.assign(profile, fields);
        },
      });
    },
    collection(name) {
      assert.equal(name, 'payment_webhook_events');
      return { doc: () => ({ set: async () => {} }) };
    },
  });

  const session = {
    id: 'cs_test_web',
    mode: 'subscription',
    payment_status: 'unpaid',
    subscription: subscription.id,
    customer: subscription.customer,
    metadata,
  };
  await send('checkout.session.completed', session);
  assert.equal(updates.length, 0);

  await send('checkout.session.async_payment_succeeded', { ...session, payment_status: 'paid' });
  assert.equal(updates.length, 1);
  assert.equal(profile.assinatura, true);
  assert.equal(profile.subscriptionId, subscription.id);

  subscription.status = 'canceled';
  await send('customer.subscription.deleted', subscription);
  assert.equal(updates.length, 2);
  assert.equal(profile.assinatura, false);
  assert.equal(profile.stripeSubscriptionStatus, 'canceled');
});

test('applies a native invoice to the recorded subscription and releases its attempt only at the end', async () => {
  const stripe = new Stripe('local-test-api-key');
  const user = 'users/test-student';
  const attempt = 'web_subscription_checkout/test-student';
  const profile = { assinatura: false, subscribeId: 'sub_native', stripeCustomerId: 'cus_native' };
  const documents = {
    [user]: profile,
    [attempt]: { channel: 'native', id: 'native-attempt', subscriptionId: 'sub_native' },
  };
  const metadata = { source: 'mh_native_subscription', userId: 'test-student', attemptId: 'native-attempt' };
  const active = {
    id: 'sub_native', customer: 'cus_native', status: 'active', metadata,
    items: { data: [{ price: { id: 'price_student', unit_amount: 2499, currency: 'brl' } }] },
  };
  let latest = active;
  stripe.subscriptions.retrieve = async (id) => {
    assert.equal(id, latest.id);
    return latest;
  };
  const send = webhook(stripe, {
    doc: (path) => path,
    async runTransaction(write) {
      await write({
        get: async (path) => ({ data: () => documents[path] }),
        update: (path, values) => Object.assign(documents[path], values),
        delete: (path) => delete documents[path],
      });
    },
    collection(name) {
      assert.equal(name, 'payment_webhook_events');
      return { doc: () => ({ set: async () => {} }) };
    },
  });
  await send('invoice.paid', { parent: { subscription_details: { subscription: active.id } } });
  assert.equal(profile.assinatura, true);

  latest = { ...active, cancel_at_period_end: true };
  await send('customer.subscription.updated', latest);
  assert.equal(profile.stripeCancelAtPeriodEnd, true);
  assert.equal(profile.assinatura, true);
  assert.ok(documents[attempt]);

  latest = { ...active, id: 'sub_previous', status: 'canceled' };
  await send('customer.subscription.deleted', latest);
  assert.equal(profile.assinatura, true);
  assert.ok(documents[attempt]);

  latest = { ...active, status: 'canceled' };
  await send('customer.subscription.deleted', latest);
  assert.equal(profile.assinatura, false);
  assert.equal(profile.stripeSubscriptionStatus, 'canceled');
  assert.equal(documents[attempt], undefined);
});

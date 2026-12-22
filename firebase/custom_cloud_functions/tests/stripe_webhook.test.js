const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { FieldValue } = require('firebase-admin/firestore');
const Stripe = require('stripe');

test('records a delayed invoice payment only after the signed settlement event', async () => {
  const stripe = new Stripe('local-test-api-key');
  const signingSecret = 'local-test-webhook-secret';
  const payments = [];
  const events = [];
  const payment = { Pago: false };
  const db = {
    doc(path) {
      assert.equal(path, 'users/test-student/pagamentos/test-invoice');
      return { path };
    },
    async runTransaction(write) {
      await write({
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
  const dependencies = {
    'firebase-functions/v1': { region: () => ({ https: { onRequest: (handler) => handler } }) },
    'firebase-admin/app': { getApps: () => [{}] },
    'firebase-admin/firestore': { FieldValue, getFirestore: () => db },
    './runtime_config': { getConfigValue: () => '' },
    './billing_client': { createBillingClient: () => stripe },
    './web_subscription_checkout': { WEB_SUBSCRIPTION_SOURCE: 'mh_web_subscription' },
  };
  const filename = require.resolve('../stripe_webhook.js');
  const sandbox = {
    exports: {},
    require: (name) => dependencies[name],
    process: { env: { STRIPE_WEBHOOK_SECRET: signingSecret } },
    console,
  };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });

  const sendEvent = async (type, paymentStatus) => {
    const payload = JSON.stringify({
      id: `evt_test_${paymentStatus}`,
      type,
      data: { object: {
        id: 'cs_test_invoice',
        mode: 'payment',
        payment_status: paymentStatus,
        metadata: { studentId: 'test-student', paymentId: 'test-invoice' },
      } },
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

  await sendEvent('checkout.session.completed', 'unpaid');
  assert.equal(payments.length, 0);
  await sendEvent('checkout.session.async_payment_succeeded', 'paid');
  await sendEvent('checkout.session.async_payment_succeeded', 'paid');
  assert.equal(payments.length, 1);
  assert.equal(payments[0].Pago, true);
  assert.equal(payments[0].stripeSessionId, 'cs_test_invoice');
  assert.ok(payments[0].updatedAt.isEqual(FieldValue.serverTimestamp()));
  assert.equal(events.length, 3);
  assert.ok(events.every((event) => event.status === 'processed'));
});

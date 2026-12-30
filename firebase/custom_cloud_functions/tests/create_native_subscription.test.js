const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

function fixture() {
  const values = new Map([["users/student", { accountType: "aluno" }]]);
  const calls = [];
  const session = {
    id: "sub_student", customer: "cus_student", status: "incomplete",
    metadata: { userId: "student", attemptId: "native-attempt" },
    latest_invoice: { payment_intent: { client_secret: "fixture", status: "requires_payment_method" } },
  };
  const doc = (path) => ({ path, get: async () => snap(path) });
  const snap = (path) => ({ exists: values.has(path), data: () => values.get(path) });
  const db = {
    doc,
    collection: () => ({ doc: () => ({ id: "native-attempt" }) }),
    runTransaction: (operation) => operation({
      get: (ref) => ref.get(),
      set: (ref, value) => values.set(ref.path, value),
      update: (ref, value) => values.set(ref.path, { ...values.get(ref.path), ...value }),
    }),
  };
  const stripe = {
    subscriptions: {
      create: async (payload, options) => {
        calls.push({ payload, options });
        return session;
      },
      retrieve: async (id) => {
        assert.equal(id, session.id);
        return session;
      },
    },
    ephemeralKeys: { create: async () => ({ secret: "ephemeral-fixture" }) },
  };
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  const https = { onRequest: (handler) => handler, HttpsError };
  const deps = {
    "firebase-functions/v1": { https, region: () => ({ runWith: () => ({ https }) }) },
    cors: () => (req, res, next) => next(),
    "firebase-admin/auth": {
      getAuth: () => ({ verifyIdToken: async (token, revoked) => {
        assert.equal(token, "test-token");
        assert.equal(revoked, true);
        return { uid: "student", email: "student@example.test", email_verified: true };
      } }),
    },
    "firebase-admin/firestore": { getFirestore: () => db },
    "./billing_client": { createBillingClient: () => stripe, billingMode: () => "test" },
    "./web_subscription_checkout": { NATIVE_SUBSCRIPTION_SOURCE: "mh_native_subscription", billingCheckout: {
      CATALOG: new Set(["aluno-mensal", "mensal"]),
      allowedPlan: (profile, plan) => profile.accountType === "aluno" && plan === "aluno-mensal",
      enabled: (flag) => flag === true,
      validatedPriceId: async (_, plan) => {
        assert.equal(plan, "aluno-mensal");
        return "price_server_student";
      },
      findBillingCustomer: async (_, __, identity) => {
        assert.equal(identity.email, "student@example.test");
        return "cus_student";
      },
    } },
  };
  const script = require.resolve("../create_native_subscription");
  const context = { exports: {}, require: (id) => deps[id], console };
  vm.runInNewContext(fs.readFileSync(script, "utf8"), context, { filename: script });

  return {
    calls, values,
    post: (body, authorized = true) => new Promise((resolve, reject) => {
      const req = { method: "POST", body, get: () => authorized ? "Bearer test-token" : "" };
      const res = { set: () => {}, status: (status) => ({ json: (payload) => resolve({ status, payload }) }) };
      Promise.resolve(context.exports.createNativeSubscription(req, res)).catch(reject);
    }),
  };
}

test("rejects anonymous requests, the wrong Stripe mode and an incompatible plan before creating payment", async () => {
  const { calls, post } = fixture();
  assert.equal((await post({ planId: "aluno-mensal", stripeMode: "test" }, false)).status, 401);
  assert.equal((await post({ planId: "aluno-mensal", stripeMode: "live" })).status, 409);
  assert.equal((await post({ planId: "mensal", stripeMode: "test" })).status, 403);
  assert.equal(calls.length, 0);
});

test("binds the Stripe subscription to the authenticated profile and resumes the same attempt", async () => {
  const { calls, values, post } = fixture();
  const result = await post({ planId: "aluno-mensal", stripeMode: "test" });
  assert.equal(result.status, 200);
  assert.equal(result.payload.stripeMode, "test");
  assert.equal(calls[0].payload.items[0].price, "price_server_student");
  assert.equal(calls[0].payload.metadata.userId, "student");
  assert.equal(calls[0].options.idempotencyKey, "mh-native-subscription-native-attempt");
  assert.equal(values.get("users/student").subscriptionId, "sub_student");
  assert.equal(values.get("users/student").assinatura, undefined);
  assert.equal((await post({ planId: "aluno-mensal", stripeMode: "test" })).status, 200);
  assert.equal(calls.length, 1);
});

test("does not create a native subscription while a web attempt is open", async () => {
  const { calls, values, post } = fixture();
  values.set("web_subscription_checkout/student", {
    id: "existing-web-attempt", plan: "aluno-mensal", expiresAt: Math.floor(Date.now() / 1000) + 600,
  });
  assert.equal((await post({ planId: "aluno-mensal", stripeMode: "test" })).status, 409);
  assert.equal(calls.length, 0);
});

const functions = require("firebase-functions/v1");
const cors = require("cors")({ origin: true });
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");
const { createBillingClient, billingMode } = require("./billing_client");
const { billingCheckout, NATIVE_SUBSCRIPTION_SOURCE } = require("./web_subscription_checkout");
const { CATALOG, allowedPlan, enabled, findBillingCustomer, validatedPriceId } = billingCheckout;

const failure = (code, message) => new functions.https.HttpsError(code, message);
const finiteStatuses = { unauthenticated: 401, "permission-denied": 403, "invalid-argument": 400,
  "failed-precondition": 409, unavailable: 503 };

async function identityFor(request) {
  const bearer = /^Bearer (.+)$/.exec(request.get("Authorization") || "");
  try {
    if (!bearer) throw new Error("missing token");
    return await getAuth().verifyIdToken(bearer[1], true);
  } catch {
    throw failure("unauthenticated", "Entre novamente na conta para assinar.");
  }
}

async function prepareNativeSubscription(request) {
  const identity = await identityFor(request);
  if (!identity.email_verified || !identity.email) {
    throw failure("failed-precondition", "Confirme o e-mail da sua conta antes de assinar.");
  }

  const { planId, stripeMode } = request.body || {};
  if (!CATALOG.has(planId)) throw failure("invalid-argument", "Escolha um plano disponível.");
  if (!["live", "test"].includes(stripeMode) || stripeMode !== billingMode()) {
    throw failure("failed-precondition", "O ambiente de pagamento do app está incorreto.");
  }

  const stripe = createBillingClient();
  if (!stripe) throw failure("unavailable", "Pagamento indisponível.");
  const db = getFirestore();
  const profileRef = db.doc("users/" + identity.uid);
  const attemptRef = db.doc("web_subscription_checkout/" + identity.uid);
  const now = Math.floor(Date.now() / 1000);
  const [profileSnapshot, attemptSnapshot] = await Promise.all([profileRef.get(), attemptRef.get()]);
  const profile = profileSnapshot.data();
  if (!profile || !allowedPlan(profile, planId, identity)) {
    throw failure("permission-denied", "Este plano não está disponível para sua conta.");
  }
  if (enabled(profile.assinatura)) {
    throw failure("failed-precondition", "Sua conta já tem uma assinatura. Veja Sua assinatura.");
  }

  const previous = attemptSnapshot.data();
  if (previous?.expiresAt > now && (previous.channel !== "native" || previous.plan !== planId)) {
    throw failure("failed-precondition", "Já existe um pagamento em andamento. Retome o plano anterior.");
  }

  const priceId = await validatedPriceId(stripe, planId);
  const customer = await findBillingCustomer(stripe, profile, identity,
    previous?.channel === "native" && previous.expiresAt > now ? previous.id : undefined);
  const newAttempt = {
    channel: "native",
    id: db.collection("web_subscription_checkout").doc().id,
    plan: planId,
    priceId,
    customer,
    expiresAt: now + 23 * 60 * 60,
  };
  const attempt = await db.runTransaction(async (transaction) => {
    const [freshProfile, freshAttempt] = await Promise.all([transaction.get(profileRef), transaction.get(attemptRef)]);
    const current = freshProfile.data();
    if (!current || !allowedPlan(current, planId, identity) || enabled(current.assinatura)) {
      throw failure("failed-precondition", "Atualize a página para verificar sua assinatura.");
    }
    const saved = freshAttempt.data();
    if (saved?.expiresAt > now) {
      if (saved.channel !== "native" || saved.plan !== planId || saved.priceId !== priceId ||
          saved.customer !== customer) {
        throw failure("failed-precondition", "Já existe um pagamento em andamento. Retome o plano anterior.");
      }
      return saved;
    }
    transaction.set(attemptRef, newAttempt);
    return newAttempt;
  });

  const expand = ["latest_invoice.payment_intent"];
  const subscription = attempt.subscriptionId
    ? await stripe.subscriptions.retrieve(attempt.subscriptionId, { expand })
    : await stripe.subscriptions.create({
        customer,
        items: [{ price: priceId }],
        payment_behavior: "default_incomplete",
        payment_settings: { save_default_payment_method: "on_subscription" },
        metadata: { source: NATIVE_SUBSCRIPTION_SOURCE, userId: identity.uid, attemptId: attempt.id },
        expand,
      }, { idempotencyKey: "mh-native-subscription-" + attempt.id });
  const intent = subscription.latest_invoice?.payment_intent;
  if (subscription.customer !== customer || subscription.metadata?.userId !== identity.uid ||
      subscription.metadata?.attemptId !== attempt.id || subscription.status !== "incomplete" ||
      !intent?.client_secret || intent.status === "succeeded") {
    throw failure("failed-precondition", "Confira o status do pagamento em Sua assinatura.");
  }

  await db.runTransaction(async (transaction) => {
    const [currentAttempt, currentProfile] = await Promise.all([transaction.get(attemptRef), transaction.get(profileRef)]);
    if (currentAttempt.data()?.id !== attempt.id || !currentProfile.exists || enabled(currentProfile.data()?.assinatura)) {
      throw failure("failed-precondition", "Atualize a página para verificar sua assinatura.");
    }
    transaction.update(attemptRef, { subscriptionId: subscription.id });
    transaction.update(profileRef, {
      customer, customerId: customer, stripeCustomerId: customer,
      subscribeId: subscription.id, subscriptionId: subscription.id,
    });
  });

  const ephemeralKey = await stripe.ephemeralKeys.create({ customer }, { apiVersion: "2020-08-27" });
  return {
    success: true, subscriptionId: subscription.id, clientSecret: intent.client_secret,
    customerId: customer, ephemeralKey: ephemeralKey.secret, stripeMode,
  };
}

exports.createNativeSubscription = functions
  .region("southamerica-east1")
  .runWith({ secrets: ["MH_STRIPE_BILLING_KEY"] })
  .https.onRequest((request, response) => {
    cors(request, response, async () => {
      response.set("Cache-Control", "no-store");
      if (request.method !== "POST") {
        return response.status(405).json({ error: "Método não permitido. Use POST." });
      }
      try {
        return response.status(200).json(await prepareNativeSubscription(request));
      } catch (error) {
        if (error instanceof functions.https.HttpsError) {
          return response.status(finiteStatuses[error.code] || 500).json({ error: error.message });
        }
        console.error("Falha ao preparar assinatura no app:", error?.code || error?.type || error?.name);
        return response.status(503).json({ error: "Não foi possível preparar o pagamento. Tente novamente." });
      }
    });
  });

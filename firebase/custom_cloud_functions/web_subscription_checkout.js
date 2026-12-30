const functions = require("firebase-functions/v1");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");
const { createBillingClient } = require("./billing_client");
const { classifyPersonalProfile } = require("./profile_role");

const SOURCE = "mh_web_subscription";
const NATIVE_SOURCE = "mh_native_subscription";
const RETURN_URL = "https://mhpersonaltrainer.com.br/profile/subscription";
const CATALOG = new Map([
  ["mensal", ["STRIPE_PRICE_ID_MENSAL", 3000, 1, "price_1RQ5T8P3w93hGHYv4fn9DkQQ"]],
  ["bimestral", ["STRIPE_PRICE_ID_BIMESTRAL", 5400, 2, "price_1RQ5T8P3w93hGHYvCfnTTdnp"]],
  ["semestral", ["STRIPE_PRICE_ID_SEMESTRAL", 15000, 6, "price_1RQ5T8P3w93hGHYve8VegKff"]],
  ["anual", ["STRIPE_PRICE_ID_ANUAL", 30000, 12, "price_1RQ5T8P3w93hGHYvld6PCdaY"]],
  ["aluno-mensal", ["STRIPE_PRICE_ID_ALUNO_MENSAL", 2499, 1, "price_1UsLxLP3w93hGHYvVpBxtdTh"]],
]);
const CLOSED_STATUSES = new Set(["canceled", "incomplete_expired"]);
const enabled = (value) => value === true || value === "true" || value === 1;
const failure = (code, message) => new functions.https.HttpsError(code, message);

function allowedPlan(profile, plan, token) {
  const accountType = String(profile.accountType || "").trim().toLowerCase();
  const role = String(profile.role || "").trim().toLowerCase();
  if (enabled(profile.admin) || token.admin === true || accountType === "admin" || role === "admin" ||
      enabled(profile.academyAccount) || ["academy", "academia"].includes(accountType) ||
      enabled(profile.acessoSuspenso)) return false;

  const isProfessional = classifyPersonalProfile(profile) === "personal";
  return isProfessional ? plan !== "aluno-mensal" : plan === "aluno-mensal";
}

async function findBillingCustomer(stripe, profile, identity, nativeAttemptId) {
  const email = identity.email.trim().toLowerCase();
  const profileCustomer = profile.stripeCustomerId || profile.customer || profile.customerId;
  const subscriptionId = profile.subscribeId || profile.subscriptionId;
  const knownSubscription = subscriptionId && await stripe.subscriptions.retrieve(subscriptionId);
  const customerId = profileCustomer || knownSubscription?.customer;
  if (knownSubscription && knownSubscription.customer !== customerId) {
    throw failure("failed-precondition", "Confira sua assinatura com o suporte financeiro.");
  }
  const matches = await stripe.customers.list({ email, limit: 2 });
  if (matches.data.length > 1 || (customerId && matches.data.some((item) => item.id !== customerId))) {
    throw failure("failed-precondition", "Há mais de um cadastro de cobrança. Fale com o suporte financeiro.");
  }
  const customer = customerId ? await stripe.customers.retrieve(customerId) : matches.data[0];
  if (customer && (customer.deleted || customer.email?.trim().toLowerCase() !== email ||
      (customer.metadata?.userId && customer.metadata.userId !== identity.uid))) {
    throw failure("failed-precondition", "Confira seu cadastro com o suporte financeiro.");
  }
  if (!customer) {
    const created = await stripe.customers.create({
      email,
      metadata: { userId: identity.uid },
    }, { idempotencyKey: `mh-web-customer-${identity.uid}` });
    return created.id;
  }
  const subscriptions = stripe.subscriptions.list({ customer: customer.id, status: "all", limit: 25 });
  for await (const subscription of subscriptions) {
    if (nativeAttemptId && subscription.status === "incomplete" &&
        subscription.metadata?.source === NATIVE_SOURCE &&
        subscription.metadata?.attemptId === nativeAttemptId) continue;
    if (!CLOSED_STATUSES.has(subscription.status)) {
      throw failure("failed-precondition", "Você já tem uma assinatura ou pagamento em andamento. Veja Sua assinatura.");
    }
  }
  return customer.id;
}

async function validatedPriceId(stripe, plan) {
  const [configKey, amount, months, productionPriceId] = CATALOG.get(plan);
  const isProduction = process.env.GCLOUD_PROJECT === "profissions-2746d" && process.env.FUNCTIONS_EMULATOR !== "true";
  const priceId = process.env[configKey]?.trim() || (isProduction ? productionPriceId : undefined);
  if (!priceId) throw failure("unavailable", "Pagamento indisponível para este plano.");
  const price = await stripe.prices.retrieve(priceId);
  const recurringMonths = price.recurring?.interval_count * ({ month: 1, year: 12 }[price.recurring?.interval] || 0);
  if (!price.active || price.currency !== "brl" || price.unit_amount !== amount || recurringMonths !== months ||
      price.recurring?.usage_type !== "licensed") {
    throw failure("unavailable", "Pagamento indisponível para este plano.");
  }
  return priceId;
}

async function checkout(data, context) {
  if (!context.auth) throw failure("unauthenticated", "Entre na conta para assinar.");
  let identity;
  try {
    identity = await getAuth().verifyIdToken(context.rawRequest.get("Authorization")?.slice(7) || "", true);
  } catch {
    throw failure("unauthenticated", "Entre novamente na conta para assinar.");
  }
  if (!identity.email_verified || !identity.email) {
    throw failure("failed-precondition", "Confirme o e-mail da sua conta antes de assinar.");
  }

  const plan = data?.plan;
  if (!CATALOG.has(plan)) throw failure("invalid-argument", "Escolha um plano disponível.");
  const db = getFirestore();
  const profileRef = db.doc(`users/${identity.uid}`);
  const attemptRef = db.doc(`web_subscription_checkout/${identity.uid}`);
  const profile = (await profileRef.get()).data();
  if (!profile || !allowedPlan(profile, plan, identity)) {
    throw failure("permission-denied", "Este plano não está disponível para sua conta.");
  }
  if (enabled(profile.assinatura)) {
    throw failure("failed-precondition", "Sua conta já tem uma assinatura. Veja Sua assinatura.");
  }
  const stripe = createBillingClient();
  if (!stripe) throw failure("unavailable", "Pagamento indisponível.");
  const priceId = await validatedPriceId(stripe, plan);

  const customer = await findBillingCustomer(stripe, profile, identity);
  const now = Math.floor(Date.now() / 1000);
  const newAttempt = {
    id: db.collection("web_subscription_checkout").doc().id,
    plan,
    priceId,
    customer,
    expiresAt: now + 35 * 60,
  };
  const attempt = await db.runTransaction(async (transaction) => {
    const [currentProfile, currentAttempt] = await Promise.all([transaction.get(profileRef), transaction.get(attemptRef)]);
    const latestProfile = currentProfile.data();
    if (!latestProfile || !allowedPlan(latestProfile, plan, identity) || enabled(latestProfile.assinatura)) {
      throw failure("failed-precondition", "Atualize a página para verificar sua assinatura.");
    }
    const previous = currentAttempt.data();
    if (previous?.expiresAt > now) {
      if (previous.channel === "native" || previous.plan !== plan || previous.priceId !== priceId || previous.customer !== customer) {
        throw failure("failed-precondition", "Já existe um checkout em andamento. Retome o plano anterior ou aguarde sua expiração.");
      }
      return previous;
    }
    transaction.set(attemptRef, newAttempt);
    return newAttempt;
  });

  let session;
  if (attempt.sessionId) {
    session = await stripe.checkout.sessions.retrieve(attempt.sessionId);
  } else {
    const metadata = { source: SOURCE, userId: identity.uid, attemptId: attempt.id };
    session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${RETURN_URL}?checkout=returned`,
      cancel_url: `${RETURN_URL}?checkout=canceled`,
      expires_at: attempt.expiresAt,
      metadata,
      subscription_data: { metadata },
    }, { idempotencyKey: `mh-web-checkout-${attempt.id}` });

    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(attemptRef);
      if (current.data()?.id === attempt.id) transaction.update(attemptRef, { sessionId: session.id });
    });
  }
  if (session.status !== "open" || !session.url) {
    throw failure("failed-precondition", "Checkout encerrado. Consulte o status em Sua assinatura.");
  }
  return { url: session.url };
}

exports.createWebSubscriptionCheckout = functions
  .region("southamerica-east1")
  .runWith({ secrets: ["MH_STRIPE_BILLING_KEY"] })
  .https.onCall(async (data, context) => {
    try {
      return await checkout(data, context);
    } catch (error) {
      if (error instanceof functions.https.HttpsError) throw error;
      console.error("Falha ao abrir checkout web:", error?.code || error?.type || error?.name);
      throw failure("unavailable", "Não foi possível abrir o pagamento. Tente novamente.");
    }
  });

exports.WEB_SUBSCRIPTION_SOURCE = SOURCE;
exports.NATIVE_SUBSCRIPTION_SOURCE = NATIVE_SOURCE;

exports.billingCheckout = { CATALOG, allowedPlan, enabled, findBillingCustomer, validatedPriceId };

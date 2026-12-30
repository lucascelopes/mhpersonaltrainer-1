const functions = require("firebase-functions/v1");
const { getApps, initializeApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { getConfigValue } = require("./runtime_config");
const { createBillingClient } = require("./billing_client");
const { WEB_SUBSCRIPTION_SOURCE, NATIVE_SUBSCRIPTION_SOURCE } = require("./web_subscription_checkout");

if (!getApps().length) {
  initializeApp();
}

const firestore = getFirestore();

const stripeWebhookSecret =
  process.env.MH_STRIPE_WEBHOOK_SIGNING_SECRET ||
  process.env.STRIPE_WEBHOOK_SECRET ||
  getConfigValue(["stripe", "webhook_secret"], "") ||
  "";

const stripe = createBillingClient();

const ACTIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing", "past_due"]);

const PRICE_PLAN_MAP = {
  price_1RjKmIP3w93hGHYvwnQ25m13: "Mensal",
  price_1RQ5T8P3w93hGHYv4fn9DkQQ: "Mensal",
  price_1RQ5T8P3w93hGHYvCfnTTdnp: "Bimestral",
  price_1RQ5T8P3w93hGHYve8VegKff: "Semestral",
  price_1RQ5T8P3w93hGHYvld6PCdaY: "Anual",
};

const uniqRefs = (refs) => {
  const map = new Map();
  refs.forEach((ref) => {
    if (!ref || !ref.id) return;
    map.set(ref.id, ref);
  });
  return Array.from(map.values());
};

const getEmailFromSession = (session) => {
  return (
    session?.customer_details?.email ||
    session?.customer_email ||
    session?.metadata?.email ||
    ""
  );
};

const toPlanName = (price) => {
  const priceId = price?.id || "";
  if (priceId && PRICE_PLAN_MAP[priceId]) return PRICE_PLAN_MAP[priceId];
  return price?.nickname || price?.product?.name || "Premium";
};

const findUsersForStripe = async ({ userId, email, customerId, accountId }) => {
  const refs = [];

  if (userId) {
    const byId = firestore.doc(`users/${userId}`);
    const snap = await byId.get();
    if (snap.exists) refs.push(byId);
  }

  if (customerId) {
    const [byCustomer, byCustomerId] = await Promise.all([
      firestore.collection("users").where("customer", "==", customerId).limit(10).get(),
      firestore.collection("users").where("customerId", "==", customerId).limit(10).get(),
    ]);
    byCustomer.docs.forEach((docSnap) => refs.push(docSnap.ref));
    byCustomerId.docs.forEach((docSnap) => refs.push(docSnap.ref));
  }

  if (accountId) {
    const [byStripeAccountId, byStripeAccountLegacy] = await Promise.all([
      firestore.collection("users").where("stripeAccountId", "==", accountId).limit(10).get(),
      firestore.collection("users").where("stripe_account_id", "==", accountId).limit(10).get(),
    ]);
    byStripeAccountId.docs.forEach((docSnap) => refs.push(docSnap.ref));
    byStripeAccountLegacy.docs.forEach((docSnap) => refs.push(docSnap.ref));
  }

  if (email) {
    const byEmail = await firestore.collection("users").where("email", "==", email).limit(10).get();
    byEmail.docs.forEach((docSnap) => refs.push(docSnap.ref));
  }

  return uniqRefs(refs);
};

const storeWebhookAudit = async (event, status, details) => {
  try {
    await firestore.collection("payment_webhook_events").doc(String(event.id || Date.now())).set(
      {
        eventId: event.id || null,
        type: event.type || null,
        account: event.account || null,
        livemode: Boolean(event.livemode),
        status,
        details: details || null,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    console.error("Falha ao registrar log de webhook:", error);
  }
};

const updateConnectStatusOnUsers = async ({ userRefs, account, source }) => {
  if (!userRefs.length || !account?.id) return;

  const requirements = account.requirements || {};
  const currentlyDue = Array.isArray(requirements.currently_due) ? requirements.currently_due : [];
  const eventuallyDue = Array.isArray(requirements.eventually_due) ? requirements.eventually_due : [];
  const active = Boolean(account.charges_enabled) && Boolean(account.payouts_enabled);

  const payload = {
    stripeAccountId: account.id,
    stripeAtivo: active,
    stripeChargesEnabled: Boolean(account.charges_enabled),
    stripePayoutsEnabled: Boolean(account.payouts_enabled),
    stripeDetailsSubmitted: Boolean(account.details_submitted),
    stripeRequirementsDueCount: currentlyDue.length,
    stripeRequirementsEventuallyDueCount: eventuallyDue.length,
    stripeDisabledReason: requirements.disabled_reason || null,
    stripeCurrentDeadline: requirements.current_deadline || null,
    stripeLastWebhookEvent: source || "account.updated",
    stripeUpdatedAt: FieldValue.serverTimestamp(),
  };

  await Promise.all(userRefs.map((ref) => ref.set(payload, { merge: true })));
};

const subscriptionFields = (subscription, source) => {

  const item = subscription?.items?.data?.[0];
  const price = item?.price || null;
  const status = String(subscription?.status || "").toLowerCase();
  const isActive = ACTIVE_SUBSCRIPTION_STATUSES.has(status);
  return {
    customer: subscription.customer || null,
    customerId: subscription.customer || null,
    subscribeId: subscription.id || null,
    subscriptionId: subscription.id || null,
    assinatura: isActive,
    planoChatGPT: isActive,
    tipoDeAssinatura: toPlanName(price),
    stripeSubscriptionStatus: status || null,
    stripePriceId: price?.id || null,
    stripePlanAmount: price?.unit_amount ?? null,
    stripePlanCurrency: price?.currency || null,
    stripeCurrentPeriodEnd: subscription.current_period_end || null,
    stripeCancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    stripeSyncedFromWebhook: source || "unknown",
    stripeUpdatedAt: FieldValue.serverTimestamp(),
  };
};

const updateSubscriptionOnUsers = async ({ userRefs, subscription, source }) => {
  if (!userRefs.length || !subscription) return;
  const fields = subscriptionFields(subscription, source);
  await Promise.all(userRefs.map((ref) => ref.set(fields, { merge: true })));
};

const updateWebSubscription = async (subscription, source, session) => {
  const { userId, attemptId } = subscription.metadata || {};
  if (!userId || !attemptId) return;
  const userRef = firestore.doc(`users/${userId}`);
  await firestore.runTransaction(async (transaction) => {
    const profile = (await transaction.get(userRef)).data();
    if (!profile) return;
    if (session) {
      const attempt = (await transaction.get(firestore.doc(`web_subscription_checkout/${userId}`))).data();
      if (attempt?.id !== attemptId || attempt.sessionId !== session.id ||
          session.customer !== subscription.customer ||
          attempt.priceId !== subscription.items?.data?.[0]?.price?.id) return;
    } else if ((profile.subscribeId || profile.subscriptionId) !== subscription.id) {
      return;
    }
    transaction.update(userRef, subscriptionFields(subscription, source));
  });
};

const updateNativeSubscription = async (subscription, source) => {
  const { userId, attemptId } = subscription.metadata || {};
  if (!userId || !attemptId || !subscription.customer) return;
  const ref = firestore.doc("users/" + userId);
  const attemptRef = firestore.doc("web_subscription_checkout/" + userId);
  const ended = subscription.status === "canceled" || subscription.status === "incomplete_expired";
  await firestore.runTransaction(async (transaction) => {
    const profile = (await transaction.get(ref)).data();
    if (!profile || (profile.subscribeId || profile.subscriptionId) !== subscription.id ||
        (profile.stripeCustomerId || profile.customer || profile.customerId) !== subscription.customer) return;

    const attempt = ended ? (await transaction.get(attemptRef)).data() : null;
    transaction.update(ref, subscriptionFields(subscription, source));
    if (attempt?.channel === "native" && attempt.id === attemptId && attempt.subscriptionId === subscription.id) {
      transaction.delete(attemptRef);
    }
  });
};

const isCheckoutSettled = (status) => status === "paid" || status === "no_payment_required";

const markInvoicePaymentAsPaid = async ({ studentId, paymentId, sessionId, paymentIntentId, amountTotal, currency }) => {
  if (!studentId || !paymentId || !sessionId) return;
  const ref = firestore.doc(`users/${studentId}/pagamentos/${paymentId}`);
  return firestore.runTransaction(async (transaction) => {
    const payment = (await transaction.get(ref)).data();
    if (!payment) return "invoice_missing";

    const recordedSession = payment.stripeSessionId || payment.stripe_session_id;
    if (recordedSession && recordedSession !== sessionId) return "invoice_session_mismatch";
    if (payment.Pago === true || payment.pago === true) {
      if (recordedSession === sessionId) return;
      return "invoice_already_paid";
    }

    const value = payment.valorDaCombranca;
    const price = typeof value === "string" ? Number(value.trim().replace(",", ".")) : value;
    if (typeof price !== "number") return "invoice_amount_mismatch";
    const expectedCents = Math.round(price * 100);
    if (currency !== "brl" || !Number.isSafeInteger(expectedCents) || expectedCents <= 0 ||
        amountTotal !== expectedCents) return "invoice_amount_mismatch";

    transaction.update(ref, {
      Pago: true,
      pago: true,
      stripeStatus: "paid",
      stripeSessionId: sessionId,
      stripePaymentIntentId: paymentIntentId || null,
      updatedAt: FieldValue.serverTimestamp(),
      datas: FieldValue.arrayUnion(new Date()),
    });
  });
};

const handleCheckoutSessionCompleted = async (session, source) => {
  const mode = String(session?.mode || "").toLowerCase();
  const settled = isCheckoutSettled(session?.payment_status);

  if (mode === "payment") {
    if (session.payment_status !== "paid") return;
    const metadata = session?.metadata || {};
    return markInvoicePaymentAsPaid({
      studentId: metadata.studentId,
      paymentId: metadata.paymentId,
      sessionId: session?.id,
      paymentIntentId: session?.payment_intent || null,
      amountTotal: session.amount_total,
      currency: session.currency,
    });
  }

  if (mode !== "subscription") return;
  const webCheckout = session.metadata?.source === WEB_SUBSCRIPTION_SOURCE;
  if (webCheckout && !settled) return;
  if (!webCheckout && source !== "checkout.session.completed") return;

  const subscriptionId = session?.subscription || null;
  const customerId = session?.customer || null;
  const userId = session?.metadata?.userId || null;
  const email = getEmailFromSession(session);
  if (!subscriptionId) return;

  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["items.data.price"],
  });

  if (webCheckout) {
    const metadata = subscription.metadata || {};
    if (metadata.source !== WEB_SUBSCRIPTION_SOURCE || metadata.userId !== userId ||
        metadata.attemptId !== session.metadata.attemptId) return;
    await updateWebSubscription(subscription, source, session);
    return;
  }
  const userRefs = await findUsersForStripe({ userId, email, customerId });
  await updateSubscriptionOnUsers({
    userRefs,
    subscription,
    source,
  });
};

const handleSubscriptionEvent = async (subscription, source, current = false) => {
  if (!subscription?.id) return;
  const billingSource = subscription.metadata?.source;
  if (billingSource === WEB_SUBSCRIPTION_SOURCE || billingSource === NATIVE_SUBSCRIPTION_SOURCE) {
    const latest = current ? subscription : await stripe.subscriptions.retrieve(subscription.id, {
      expand: ["items.data.price"],
    });
    if (latest.metadata?.source === WEB_SUBSCRIPTION_SOURCE) {
      await updateWebSubscription(latest, source);
    } else if (latest.metadata?.source === NATIVE_SUBSCRIPTION_SOURCE) {
      await updateNativeSubscription(latest, source);
    }
    return;
  }
  const customerId = subscription?.customer || null;
  const userRefs = await findUsersForStripe({ customerId });
  await updateSubscriptionOnUsers({ userRefs, subscription, source });
};

const handleInvoiceEvent = async (invoice, source) => {
  const subscriptionRef = invoice?.parent?.subscription_details?.subscription || invoice?.subscription;
  const subscriptionId = typeof subscriptionRef === "string" ? subscriptionRef : subscriptionRef?.id;
  if (!subscriptionId) return;

  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["items.data.price"],
  });
  await handleSubscriptionEvent(subscription, source, true);
};

const handleConnectedAccountEvent = async (event, source) => {
  const rawAccount =
    event?.type === "account.application.deauthorized"
      ? {
          id: event?.data?.object?.account || event?.account || null,
          charges_enabled: false,
          payouts_enabled: false,
          details_submitted: false,
          requirements: {
            disabled_reason: "application.deauthorized",
            currently_due: [],
            eventually_due: [],
            current_deadline: null,
          },
          metadata: event?.data?.object?.metadata || {},
        }
      : event?.data?.object;

  const accountId = rawAccount?.id || null;
  if (!accountId) return;

  const metadataUserId = rawAccount?.metadata?.userId || null;
  const refs = await findUsersForStripe({
    userId: metadataUserId,
    accountId,
  });
  await updateConnectStatusOnUsers({
    userRefs: refs,
    account: rawAccount,
    source,
  });
};

exports.stripeWebhook = functions
  .region("southamerica-east1")
  .runWith({ secrets: ["MH_STRIPE_BILLING_KEY", "MH_STRIPE_WEBHOOK_SIGNING_SECRET"] })
  .https.onRequest(async (req, res) => {
    if (req.method !== "POST") {
      return res.status(405).send("Method not allowed");
    }

    if (!stripe || !stripeWebhookSecret) {
      return res.status(500).json({
        error: "Stripe webhook nao configurado",
        details:
          "Defina STRIPE_SECRET_KEY e STRIPE_WEBHOOK_SECRET (ou functions config stripe.secret / stripe.webhook_secret).",
      });
    }

    const signature = req.headers["stripe-signature"];
    if (!signature) {
      return res.status(400).send("Missing stripe signature");
    }

    let event;
    try {
      event = stripe.webhooks.constructEvent(
        req.rawBody,
        signature,
        stripeWebhookSecret
      );
    } catch (err) {
      console.error("Falha ao validar assinatura do webhook Stripe:", err);
      return res.status(400).send(`Webhook signature verification failed: ${err.message}`);
    }

    try {
      let invoiceReview;
      switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
          invoiceReview = await handleCheckoutSessionCompleted(event.data.object, event.type);
          break;
        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted":
          await handleSubscriptionEvent(event.data.object, event.type);
          break;
        case "invoice.paid":
        case "invoice.payment_succeeded":
        case "invoice.payment_failed":
          await handleInvoiceEvent(event.data.object, event.type);
          break;
        case "account.updated":
        case "account.application.deauthorized":
          await handleConnectedAccountEvent(event, event.type);
          break;
        default:
          break;
      }

      await storeWebhookAudit(event, invoiceReview ? "needs_review" : "processed", invoiceReview);
      return res.status(200).json({ received: true });
    } catch (err) {
      console.error("Erro ao processar webhook Stripe:", event.type, err);
      await storeWebhookAudit(event, "failed", err.message || String(err));
      return res.status(500).json({
        error: "Erro ao processar webhook Stripe",
        details: err.message,
      });
    }
  });

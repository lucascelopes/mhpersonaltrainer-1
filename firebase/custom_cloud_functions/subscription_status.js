const functions = require("firebase-functions/v1");
const cors = require("cors")({ origin: true });
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();
const { createBillingClient } = require("./billing_client");
const { WEB_SUBSCRIPTION_SOURCE } = require("./web_subscription_checkout");

if (!admin.apps.length) {
  admin.initializeApp();
}

const firestore = admin.firestore();
const stripe = createBillingClient();

const buildNormalized = (subscription) => {
  const item = subscription?.items?.data?.[0];
  const price = item?.price || subscription?.plan || null;
  return {
    subscriptionId: subscription?.id,
    customerId: subscription?.customer,
    status: subscription?.status,
    subscriptionStatus: subscription?.status,
    currentPeriodEnd: subscription?.current_period_end,
    cancelAtPeriodEnd: subscription?.cancel_at_period_end === true,
    cancelAt: subscription?.cancel_at,
    canManageBilling: true,
    created: subscription?.created,
    startDate: subscription?.start_date,
    planName: price?.nickname || price?.product?.name,
    planAmount: price?.unit_amount,
    planCurrency: price?.currency,
    priceId: price?.id,
    price,
    plan: price?.nickname || price?.id,
    subscription,
  };
};

exports.subscriptionStatus = functions
  .region("southamerica-east1")
  .runWith({ secrets: ["MH_STRIPE_BILLING_KEY"] })
  .https.onRequest((req, res) => {
    cors(req, res, async () => {
      if (req.method !== "POST") {
        return res
          .status(405)
          .json({ error: "Metodo nao permitido. Use POST." });
      }

      try {
        if (!stripe) {
          return res.status(503).json({ error: "A consulta de cobrança está indisponível." });
        }

        const bearer = /^Bearer (.+)$/.exec(req.get('Authorization') || '');
        let identity;
        try {
          if (!bearer) throw new Error('missing token');
          identity = await admin.auth().verifyIdToken(bearer[1], true);
        } catch {
          return res.status(401).json({ error: 'Autenticação necessária.' });
        }
        const userSnap = await firestore.doc(`users/${identity.uid}`).get();
        if (!userSnap.exists) return res.status(404).json({ error: 'Conta não encontrada.' });
        const userData = userSnap.data() || {};
        let subId = userData.subscribeId || userData.subscriptionId;
        let custId = userData.stripeCustomerId || userData.customer || userData.customerId;
        const userEmail = identity.email_verified ? identity.email || userData.email || '' : '';

        let subscription = null;
        if (subId) {
          subscription = await stripe.subscriptions.retrieve(subId, {
            expand: ["latest_invoice.payment_intent", "items.data.price"],
          });
        } else if (custId) {
          const list = await stripe.subscriptions.list({
            customer: custId,
            status: "all",
            limit: 1,
            expand: ["data.latest_invoice.payment_intent", "data.items.data.price"],
          });
          subscription = list.data?.[0] || null;
        } else if (userEmail) {
          const customers = await stripe.customers.list({
            email: userEmail,
            limit: 2,
          });
          if (customers.data.length > 1) {
            return res.status(409).json({ error: 'Há mais de um cadastro de cobrança. Abra um chamado para localizar o seu.' });
          }
          const customer = customers.data?.[0];
          if (customer?.id) {
            custId = customer.id;
            const list = await stripe.subscriptions.list({
              customer: customer.id,
              status: "all",
              limit: 1,
              expand: ["data.latest_invoice.payment_intent", "data.items.data.price"],
            });
            subscription = list.data?.[0] || null;
          }
        }

        if (!subscription) {
          return res.status(200).json({ status: "not_found", canManageBilling: Boolean(custId && userEmail) });
        }

        const subscriptionCustomer = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id;
        if ((custId && subscriptionCustomer !== custId) ||
            (!custId && (!userEmail || (await stripe.customers.retrieve(subscriptionCustomer)).email?.toLowerCase() !== userEmail.toLowerCase()))) {
          return res.status(403).json({ error: 'Assinatura não pertence à conta.' });
        }

        if (subscription.metadata?.source === WEB_SUBSCRIPTION_SOURCE &&
            ["active", "trialing", "past_due"].includes(subscription.status) &&
            subscription.id !== subId) {
          return res.status(200).json({ status: "incomplete", canManageBilling: false });
        }
        return res.status(200).json(buildNormalized(subscription));
      } catch (err) {
        console.error("Erro ao consultar assinatura:", err?.code || err?.type);
        return res.status(500).json({ error: "Não foi possível consultar a assinatura." });
      }
    });
  });

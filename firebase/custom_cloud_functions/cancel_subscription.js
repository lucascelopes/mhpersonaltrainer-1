const functions = require("firebase-functions/v1");
const cors = require("cors")({ origin: true });
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();
const { getConfigValue } = require("./runtime_config");

const stripeSecret =
  process.env.STRIPE_SECRET_KEY ||
  process.env.STRIPE_LIVE_SECRET_KEY ||
  getConfigValue(["stripe", "secret"], "") ||
  "";

const stripe = require("stripe")(stripeSecret, {
  apiVersion: "2022-11-15",
});

exports.cancelSubscription = functions
  .region("southamerica-east1")
  .https.onRequest((req, res) => {
    cors(req, res, async () => {
      if (req.method !== "POST") {
        return res
          .status(405)
          .json({ error: "Metodo nao permitido. Use POST." });
      }

      try {
        if (!stripeSecret) {
          return res.status(500).json({
            error: "Stripe nao configurado",
            details:
              "Defina STRIPE_SECRET_KEY ou functions.config().stripe.secret no ambiente da function.",
          });
        }

        const { subscriptionId } = req.body || {};
        if (typeof subscriptionId !== 'string' || !/^sub_[a-zA-Z0-9]+$/.test(subscriptionId)) {
          return res.status(400).json({ error: "subscriptionId ausente." });
        }

        const bearer = /^Bearer (.+)$/.exec(req.get('Authorization') || '');
        let identity;
        try {
          if (!bearer) throw new Error('missing token');
          identity = await admin.auth().verifyIdToken(bearer[1], true);
        } catch {
          return res.status(401).json({ error: 'Autenticação necessária.' });
        }
        if (!identity.email_verified || !identity.email) {
          return res.status(403).json({ error: 'Confirme seu e-mail para cancelar.' });
        }
        const current = await stripe.subscriptions.retrieve(subscriptionId);
        const customer = await stripe.customers.retrieve(current.customer);
        if (customer.deleted || !customer.email ||
            customer.email.toLowerCase() !== identity.email.toLowerCase()) {
          return res.status(403).json({ error: 'Assinatura não pertence à conta.' });
        }
        if (req.body?.action === 'portal') {
          const session = await stripe.billingPortal.sessions.create({
            customer: customer.id,
            return_url: 'https://mhpersonaltrainer.com.br/profile/subscription',
          });
          return res.status(200).json({ success: true, url: session.url });
        }

        const subscription = await stripe.subscriptions.update(subscriptionId, {
          cancel_at_period_end: true,
        });

        return res.status(200).json({
          success: true,
          subscriptionId: subscription.id,
          status: subscription.status,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
        });
      } catch (err) {
        console.error("Erro ao cancelar assinatura:", err);
        return res.status(500).json({
          error: "Erro ao cancelar assinatura",
          details: err.message,
        });
      }
    });
  });

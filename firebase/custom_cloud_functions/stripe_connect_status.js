const functions = require("firebase-functions/v1");
const cors = require("cors")({ origin: true });
const admin = require("firebase-admin");
const Stripe = require("stripe");
const { getConfigValue } = require("./runtime_config");

if (!admin.apps.length) {
  admin.initializeApp();
}

const firestore = admin.firestore();
const stripeSecret =
  process.env.STRIPE_SECRET_KEY ||
  getConfigValue(["stripe", "secret"], "") ||
  "";

let stripe;

exports.stripeConnectStatus = functions
  .region("southamerica-east1")
  .https.onRequest((req, res) => {
    cors(req, res, async () => {
      if (req.method !== "POST") {
        return res
          .status(405)
          .json({ error: "Metodo nao permitido. Use POST." });
      }

      try {
        const { userId, accountId: bodyAccountId } = req.body || {};
        let accountId = bodyAccountId;

        if (!accountId && userId) {
          const userSnap = await firestore.doc(`users/${userId}`).get();
          if (userSnap.exists) {
            const data = userSnap.data() || {};
            accountId = data.stripeAccountId || data.stripe_account_id;
          }
        }

        if (!accountId) {
          if (!userId) return res.status(400).json({ error: "Account ID ausente." });
          return res.status(200).json({
            accountId: null,
            chargesEnabled: false,
            payoutsEnabled: false,
            detailsSubmitted: false,
          });
        }
        if (!stripeSecret) {
          return res.status(500).json({ error: "Stripe nao configurado" });
        }

        stripe ||= new Stripe(stripeSecret, { apiVersion: "2022-11-15" });
        const account = await stripe.accounts.retrieve(accountId);
        return res.status(200).json({
          accountId: account.id,
          chargesEnabled: account.charges_enabled,
          payoutsEnabled: account.payouts_enabled,
          detailsSubmitted: account.details_submitted,
          requirements: account.requirements || null,
        });
      } catch (err) {
        console.error("Erro ao consultar status do Stripe Connect:", err);
        return res.status(500).json({ error: "Erro ao consultar status do Stripe" });
      }
    });
  });

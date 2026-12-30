const functions = require("firebase-functions/v1");
const cors = require("cors")({ origin: true });
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();
const { createBillingClient } = require("./billing_client");
const stripe = createBillingClient();

exports.cancelSubscription = functions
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
          return res.status(503).json({ error: "O gerenciamento de cobrança está indisponível." });
        }

        const { subscriptionId, action } = req.body || {};
        if (subscriptionId != null && (typeof subscriptionId !== 'string' || !/^sub_[a-zA-Z0-9]+$/.test(subscriptionId))) {
          return res.status(400).json({ error: "Assinatura inválida." });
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
          return res.status(403).json({ error: 'Confirme seu e-mail para gerenciar a cobrança.' });
        }
        const profile = (await admin.firestore().doc(`users/${identity.uid}`).get()).data();
        if (!profile) return res.status(404).json({ error: "Conta não encontrada." });
        const subscriptionKey = subscriptionId || profile.subscribeId || profile.subscriptionId;
        let customerKey = profile.stripeCustomerId || profile.customer || profile.customerId;
        let current = null;
        if (action !== 'portal' && subscriptionKey) current = await stripe.subscriptions.retrieve(subscriptionKey);
        if (!customerKey && subscriptionKey) {
          current = current || await stripe.subscriptions.retrieve(subscriptionKey);
          customerKey = current.customer;
        }
        if (!customerKey && action === 'portal') {
          const matches = await stripe.customers.list({ email: identity.email, limit: 2 });
          if (matches.data.length === 1) customerKey = matches.data[0].id;
        }
        if (!customerKey) return res.status(404).json({ error: "Cadastro de cobrança não encontrado. Abra um chamado para obter ajuda." });
        const customer = await stripe.customers.retrieve(customerKey);
        if (customer.deleted || !customer.email ||
            customer.email.toLowerCase() !== identity.email.toLowerCase() ||
            (current && current.customer !== customer.id)) {
          return res.status(403).json({ error: 'Assinatura não pertence à conta.' });
        }
        if (action === 'portal') {
          const session = await stripe.billingPortal.sessions.create({
            customer: customer.id,
            return_url: 'https://mhpersonaltrainer.com.br/profile/subscription',
          });
          return res.status(200).json({ success: true, url: session.url });
        }

        if (!current) return res.status(404).json({ error: "Assinatura não encontrada." });
        if (!['active', 'trialing', 'past_due'].includes(current.status)) {
          return res.status(409).json({ error: "Não há renovação ativa para desativar nesta assinatura." });
        }
        const subscription = current.cancel_at_period_end ? current : await stripe.subscriptions.update(current.id, {
          cancel_at_period_end: true,
        });

        return res.status(200).json({
          success: true,
          subscriptionId: subscription.id,
          status: subscription.status,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
          currentPeriodEnd: subscription.current_period_end,
        });
      } catch (err) {
        console.error("Erro ao gerenciar cobrança:", err?.code || err?.type);
        return res.status(500).json({ error: "Não foi possível gerenciar a cobrança agora." });
      }
    });
  });

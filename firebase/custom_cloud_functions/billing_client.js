const Stripe = require("stripe");
const { getConfigValue } = require("./runtime_config");

function billingKey() {
  return process.env.MH_STRIPE_BILLING_KEY || process.env.STRIPE_SECRET_KEY ||
    process.env.STRIPE_LIVE_SECRET_KEY ||
    getConfigValue(["stripe", "secret"], "");
}

function billingMode() {
  const key = billingKey();
  if (/^[rs]k_live_/.test(key)) return "live";
  if (/^(?:[rs]k|rkcs)_test_/.test(key)) return "test";
  return null;
}

function createBillingClient() {
  const key = billingKey();
  if (!key) return null;

  const options = { apiVersion: "2022-11-15", timeout: 15000 };
  if (process.env.FUNCTIONS_EMULATOR === "true" && process.env.GCLOUD_PROJECT === "demo-mhportal-qa") {
    const port = Number(process.env.MH_QA_STRIPE_PORT);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    Object.assign(options, { host: "127.0.0.1", port, protocol: "http" });
  }
  return new Stripe(key, options);
}

module.exports = { createBillingClient, billingMode };

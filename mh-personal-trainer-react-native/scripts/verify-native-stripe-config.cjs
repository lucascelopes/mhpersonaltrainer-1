if (process.env.EAS_BUILD_PROFILE === "production") {
  const key = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || "";
  if (!key.startsWith("pk_live_") || process.env.EXPO_PUBLIC_STRIPE_MODE !== "live") {
    console.error("Configure a chave pública Stripe de produção no ambiente Production do Expo.");
    process.exitCode = 1;
  }
}

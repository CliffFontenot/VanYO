export async function register() {
  const { readStripeSecretKey } = await import("./lib/stripe-key");
  // A live or malformed key must stop the server. A missing key does not.
  readStripeSecretKey();

  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { ensureDatabase } = await import("./lib/db");
    await ensureDatabase();
  }
}

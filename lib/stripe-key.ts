/** Missing key keeps the local TEST button. Any other value refuses to run. */
const TEST_SECRET_KEY = /^sk_test_[A-Za-z0-9]+$/;

export class TestKeyRequiredError extends Error {
  constructor() {
    super("STRIPE_SECRET_KEY must start with sk_test_.");
    this.name = "TestKeyRequiredError";
  }
}

/**
 * Read STRIPE_SECRET_KEY. An empty value disables Stripe.
 * A value that is not an sk_test_ key throws, so a live key never runs.
 */
export function readStripeSecretKey(): string | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (key === undefined || key === "") {
    return null;
  }
  if (!TEST_SECRET_KEY.test(key)) {
    throw new TestKeyRequiredError();
  }
  return key;
}


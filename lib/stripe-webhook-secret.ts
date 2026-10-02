/** Missing or rejected secret makes the webhook route return 500. /pay/return does not read it. */
const WEBHOOK_SECRET_PATTERN = /^whsec_[A-Za-z0-9+/=_-]{8,200}$/;

export class WebhookSecretError extends Error {
  constructor() {
    super("STRIPE_WEBHOOK_SECRET must start with whsec_.");
    this.name = "WebhookSecretError";
  }
}

/**
 * Read STRIPE_WEBHOOK_SECRET. An empty value means the webhook is not configured.
 * Any other value that is not a whsec_ signing secret throws, and is never used.
 */
export function readStripeWebhookSecret(): string | null {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (secret === undefined || secret === "") {
    return null;
  }
  if (!WEBHOOK_SECRET_PATTERN.test(secret)) {
    throw new WebhookSecretError();
  }
  return secret;
}

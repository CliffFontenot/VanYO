import Stripe from "stripe";
import { settleStripeCheckout } from "@/lib/stripe-checkout";
import { readStripeSecretKey, TestKeyRequiredError } from "@/lib/stripe-key";
import { readStripeWebhookSecret, WebhookSecretError } from "@/lib/stripe-webhook-secret";

export async function POST(request: Request): Promise<Response> {
  try {
    return await handleStripeWebhook(request);
  } catch (error) {
    if (error instanceof TestKeyRequiredError) {
      console.error("[stripe-webhook] STRIPE_SECRET_KEY must start with sk_test_.");
      return Response.json({ error: "Stripe test key required." }, { status: 500 });
    }
    console.error("[stripe-webhook] Webhook failed.");
    return Response.json({ error: "Webhook failed." }, { status: 500 });
  }
}

async function handleStripeWebhook(request: Request): Promise<Response> {
  let secret: string | null;
  try {
    secret = readStripeWebhookSecret();
  } catch (error) {
    if (error instanceof WebhookSecretError) {
      console.error("[stripe-webhook] STRIPE_WEBHOOK_SECRET must start with whsec_.");
      return Response.json({ error: "Webhook secret is invalid." }, { status: 500 });
    }
    throw error;
  }
  if (!secret) {
    console.error("[stripe-webhook] STRIPE_WEBHOOK_SECRET is missing.");
    return Response.json({ error: "Webhook secret is missing." }, { status: 500 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    console.error("[stripe-webhook] Signature verification failed.");
    return Response.json({ error: "Invalid signature." }, { status: 400 });
  }

  // Stripe signs the raw body. Parse it only after the signature check.
  const payload = await request.text();
  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(payload, signature, secret);
  } catch {
    console.error("[stripe-webhook] Signature verification failed.");
    return Response.json({ error: "Invalid signature." }, { status: 400 });
  }

  if (event.livemode) {
    console.error("[stripe-webhook] Rejected a live-mode event.");
    return Response.json({ error: "Live mode is not accepted." }, { status: 400 });
  }
  try {
    // A live or malformed key refuses to run. A missing key is handled when marking.
    readStripeSecretKey();
  } catch (error) {
    if (error instanceof TestKeyRequiredError) {
      console.error("[stripe-webhook] STRIPE_SECRET_KEY must start with sk_test_.");
      return Response.json({ error: "Stripe test key required." }, { status: 500 });
    }
    throw error;
  }
  if (event.account) {
    console.error("[stripe-webhook] Rejected a Connect event.");
    return Response.json({ error: "Connect is not accepted." }, { status: 400 });
  }
  if (event.type !== "checkout.session.completed") {
    return Response.json({ received: true });
  }

  const session = event.data.object;
  if (session.livemode) {
    console.error("[stripe-webhook] Rejected a live-mode event.");
    return Response.json({ error: "Live mode is not accepted." }, { status: 400 });
  }

  const settled = await settleStripeCheckout(session.id, session.amount_total);
  if (!settled.ok) {
    console.error(`[stripe-webhook] Not marked: ${settled.reason}`);
    if (settled.reason === "livemode") {
      return Response.json({ error: "Live mode is not accepted." }, { status: 400 });
    }
    if (settled.reason === "unconfigured" || settled.reason === "stripe" || settled.reason === "full") {
      return Response.json({ error: "Payment was not marked." }, { status: 500 });
    }
    return Response.json({ received: true, marked: false });
  }
  if (settled.already) {
    return Response.json({ received: true });
  }
  return Response.json({ received: true, marked: true });
}

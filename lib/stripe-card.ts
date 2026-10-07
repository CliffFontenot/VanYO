import Stripe from "stripe";
import { readStripeSecretKey, TestKeyRequiredError } from "@/lib/stripe-key";
import { isStripeSessionId } from "@/lib/test-payment";

export type TestCardSummary = {
  brand: string;
  last4: string;
};

/** Last four digits from a test-mode Checkout Session. Live mode returns nothing. */
export async function lookupTestCard(sessionId: string): Promise<TestCardSummary | null> {
  if (!isStripeSessionId(sessionId)) {
    return null;
  }
  let key: string | null;
  try {
    key = readStripeSecretKey();
  } catch (error) {
    if (error instanceof TestKeyRequiredError) {
      return null;
    }
    throw error;
  }
  if (!key) {
    return null;
  }

  try {
    const stripe = new Stripe(key);
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["payment_intent.payment_method"],
    });
    if (session.livemode) {
      return null;
    }
    return cardFromSession(session);
  } catch (error) {
    if (error instanceof TestKeyRequiredError) {
      return null;
    }
    console.error("[receipt] card summary was not read");
    return null;
  }
}

function cardFromSession(session: Stripe.Checkout.Session): TestCardSummary | null {
  const intent = session.payment_intent;
  if (!intent || typeof intent === "string") {
    return null;
  }
  const method = intent.payment_method;
  if (!method || typeof method === "string" || method.type !== "card" || !method.card) {
    return null;
  }
  const last4 = method.card.last4 ?? "";
  const brand = method.card.brand ?? "";
  if (!/^\d{4}$/.test(last4) || !/^[a-z0-9 _-]{1,24}$/i.test(brand)) {
    return null;
  }
  return { brand: brand.toLowerCase(), last4 };
}

const CARD_BRAND_LABEL: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  discover: "Discover",
  diners: "Diners",
  jcb: "JCB",
  unionpay: "UnionPay",
};

export function cardBrandLabel(brand: string | null): string {
  if (!brand) {
    return "Card";
  }
  return CARD_BRAND_LABEL[brand] ?? "Card";
}

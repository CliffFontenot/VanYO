import { isStripeSessionId, type TestPayment } from "@/lib/test-payment";

export type SessionFacts = {
  id: string;
  livemode: boolean;
  mode: string;
  status: string | null;
  paymentStatus: string;
  currency: string | null;
  amountTotal: number | null;
  amountSubtotal: number | null;
  presentmentCurrency: string | null;
  metadata: Record<string, string> | null;
  /** True only when the PaymentIntent shows a fee, transfer, or connected account. */
  connect: boolean;
  /** True when the PaymentIntent object was expanded and could be inspected. */
  intentReady: boolean;
};

export type CheckoutExpectation = {
  amountRon: number;
  headcount: number;
};

export type CheckoutJudgement = "ok" | "unpaid" | "mismatch" | "livemode" | "connect" | "invalid";

/**
 * Decide whether a retrieved Checkout Session may mark the ledger Achitat.
 * Amounts come from the server expectation, never from the browser.
 */
export function judgeCheckout(
  facts: SessionFacts,
  payment: TestPayment,
  expected: CheckoutExpectation,
): CheckoutJudgement {
  if (!isStripeSessionId(facts.id)) {
    return "invalid";
  }
  if (facts.livemode) {
    return "livemode";
  }
  if (facts.connect) {
    return "connect";
  }
  if (facts.mode !== "payment") {
    return "invalid";
  }
  if (facts.paymentStatus !== "paid" || facts.status !== "complete") {
    return facts.paymentStatus === "unpaid" || facts.status === "open" || facts.status === "expired"
      ? "unpaid"
      : "invalid";
  }
  if (!facts.intentReady) {
    return "connect";
  }
  if (facts.currency !== "ron") {
    return "mismatch";
  }
  if (facts.presentmentCurrency !== null && facts.presentmentCurrency !== "ron") {
    return "mismatch";
  }
  const expectedBani = expected.amountRon * 100;
  if (facts.amountTotal !== expectedBani) {
    return "mismatch";
  }
  if (facts.amountSubtotal !== null && facts.amountSubtotal !== expectedBani) {
    return "mismatch";
  }
  if (
    payment.stripeSessionId !== facts.id ||
    payment.amountRon !== expected.amountRon ||
    payment.headcount !== expected.headcount
  ) {
    return "mismatch";
  }
  const metadata = facts.metadata;
  if (!metadata) {
    return "mismatch";
  }
  if (
    metadata.paymentId !== payment.id ||
    metadata.subject !== payment.subject ||
    metadata.subjectId !== payment.subjectId ||
    metadata.tripId !== payment.tripId ||
    metadata.date !== payment.date ||
    metadata.amountRon !== String(expected.amountRon) ||
    metadata.headcount !== String(expected.headcount) ||
    metadata.label !== "TEST"
  ) {
    return "mismatch";
  }
  return "ok";
}

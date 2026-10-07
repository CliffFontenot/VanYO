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
  /** Ticket fare, whole RON. */
  amountRon: number;
  /** Booking fee in bani. Zero when the session was created before the fee was charged. */
  feeBani: number;
  /** Ticket fare in bani plus the booking fee. This is the Stripe total. */
  totalBani: number;
  headcount: number;
  /** True when Checkout charged the ticket only. */
  legacy: boolean;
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
  if (expected.totalBani !== expected.amountRon * 100 + expected.feeBani) {
    return "invalid";
  }
  if (facts.amountTotal !== expected.totalBani) {
    return "mismatch";
  }
  if (facts.amountSubtotal !== null && facts.amountSubtotal !== expected.totalBani) {
    return "mismatch";
  }
  if (
    payment.stripeSessionId !== facts.id ||
    payment.amountRon !== expected.amountRon ||
    (payment.feeBani ?? 0) !== expected.feeBani ||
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
  if (expected.legacy) {
    if (metadata.feeBani !== undefined && metadata.feeBani !== "0") {
      return "mismatch";
    }
    return "ok";
  }
  if (metadata.feeBani !== String(expected.feeBani) || metadata.totalBani !== String(expected.totalBani)) {
    return "mismatch";
  }
  return "ok";
}

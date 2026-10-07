import { headers } from "next/headers";
import Stripe from "stripe";
import { browserOriginFrom } from "@/lib/checkout-origin";
import { getDeparture, tripSeatCapacity } from "@/lib/departures";
import { fareFor } from "@/lib/segment-fares";
import { readOcasie } from "@/lib/ocasii";
import { attachStripeSession, markStripePaymentAchitat, readPayments } from "@/lib/payments";
import { readStripeSecretKey, TestKeyRequiredError } from "@/lib/stripe-key";
import { paymentFeeBani } from "@/lib/booking-fee";
import { checkoutSessionCreateParams, draftFeeBani, safeReturnPath, stripeSuccessUrl } from "@/lib/stripe-session";
import { judgeCheckout, type CheckoutExpectation, type SessionFacts } from "@/lib/stripe-verify";
import { isStripeSessionId, type TestPayment } from "@/lib/test-payment";

const UNPAID_MESSAGE = "Nu am marcat plata Achitat.";

export type StripeReturnResult = {
  paid: boolean;
  /** Ticket fare plus the booking fee, in bani. Null when the payment was not marked. */
  chargedBani: number | null;
  paidAt: string | null;
  message: string | null;
  returnHref: string;
  returnLabel: string;
  revalidateTripId: string | null;
  revalidateOcasieId: string | null;
  /** Set only after a verified boarding payment. Never a trip id on its own. */
  shareBoardingId: string | null;
  paymentId: string | null;
};

export type StripeSettleReason =
  | "unconfigured"
  | "invalid"
  | "stripe"
  | "missing"
  | "expected"
  | "unpaid"
  | "livemode"
  | "connect"
  | "mismatch"
  | "missing-trip"
  | "full"
  | "cancelled";

export type StripeSettleResult =
  | { ok: true; payment: TestPayment; already: boolean }
  | { ok: false; reason: StripeSettleReason; payment: TestPayment | null };

export async function openStripeCheckout(input: {
  payment: TestPayment;
  productName: string;
  cancelPath: string;
}): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const key = readStripeSecretKey();
  if (!key) {
    return { ok: false, message: "Stripe nu este configurat. Plata rămâne Neachitat." };
  }
  if (!safeReturnPath(input.cancelPath)) {
    return { ok: false, message: "Nu pot deschide Stripe de pe acest domeniu. Plata rămâne Neachitat." };
  }

  const origin = await readBrowserOrigin();
  if (!origin) {
    return { ok: false, message: "Nu pot deschide Stripe de pe acest domeniu. Plata rămâne Neachitat." };
  }

  const feeBani = draftFeeBani(input.payment.amountRon, input.payment.headcount, input.payment.feeBani);
  if (feeBani === null) {
    return { ok: false, message: "Taxa de rezervare nu corespunde tarifului. Plata rămâne Neachitat." };
  }

  const params = checkoutSessionCreateParams({
    paymentId: input.payment.id,
    subject: input.payment.subject,
    subjectId: input.payment.subjectId,
    tripId: input.payment.tripId,
    date: input.payment.date,
    amountRon: input.payment.amountRon,
    feeBani,
    headcount: input.payment.headcount,
    productName: input.productName,
    successUrl: stripeSuccessUrl(origin),
    cancelUrl: `${origin}${input.cancelPath}`,
  });

  let session: Stripe.Checkout.Session;
  try {
    const stripe = new Stripe(key);
    session = await stripe.checkout.sessions.create(params, {
      idempotencyKey: `drum-bun-${input.payment.id}-${input.payment.amountRon}-${feeBani}-${input.payment.headcount}`,
    });
  } catch (error) {
    if (error instanceof TestKeyRequiredError) {
      throw error;
    }
    if (!isStripeApiError(error)) {
      throw error;
    }
    return { ok: false, message: "Stripe nu a deschis sesiunea. Plata rămâne Neachitat." };
  }

  if (!session.url || !isStripeSessionId(session.id)) {
    return { ok: false, message: "Stripe nu a deschis sesiunea. Plata rămâne Neachitat." };
  }

  const attached = await attachStripeSession(input.payment.id, session.id);
  if (!attached) {
    return { ok: false, message: "Plata nu a putut fi salvată. Statusul rămâne Neachitat." };
  }
  return { ok: true, url: session.url };
}

/**
 * Verify a Checkout Session with Stripe and mark the local row Achitat once.
 * The Stripe total must be the ticket fare plus the stored booking fee.
 * Pass stripeAmountTotal when the caller already read it (the webhook event)
 * so a mismatch is not marked. /pay/return and the webhook both call this.
 */
export async function settleStripeCheckout(
  sessionId: string,
  stripeAmountTotal?: number | null,
): Promise<StripeSettleResult> {
  const key = readStripeSecretKey();
  if (!key) {
    return { ok: false, reason: "unconfigured", payment: null };
  }
  if (!isStripeSessionId(sessionId)) {
    return { ok: false, reason: "invalid", payment: null };
  }

  let session: Stripe.Checkout.Session;
  try {
    const stripe = new Stripe(key);
    session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["payment_intent"],
    });
  } catch (error) {
    if (error instanceof TestKeyRequiredError) {
      throw error;
    }
    if (!isStripeApiError(error)) {
      throw error;
    }
    return { ok: false, reason: "stripe", payment: null };
  }

  if (stripeAmountTotal !== undefined && session.amount_total !== stripeAmountTotal) {
    return { ok: false, reason: "mismatch", payment: null };
  }

  const facts = sessionFacts(session);
  const payments = await readPayments();
  const payment = payments.find((item) => item.stripeSessionId === facts.id) ?? null;
  if (!payment) {
    return { ok: false, reason: "missing", payment: null };
  }

  const expected = await expectedCharge(payment);
  if (!expected) {
    return { ok: false, reason: "expected", payment };
  }

  const judgement = judgeCheckout(facts, payment, expected);
  if (judgement !== "ok") {
    return { ok: false, reason: judgement, payment };
  }

  if (facts.amountTotal !== expected.totalBani) {
    return { ok: false, reason: "mismatch", payment };
  }

  const capacity = await tripSeatCapacity(payment.tripId);
  if (capacity === null) {
    return { ok: false, reason: "missing-trip", payment };
  }

  const marked = await markStripePaymentAchitat({
    paymentId: payment.id,
    sessionId: facts.id,
    amountRon: expected.amountRon,
    feeBani: expected.legacy ? null : expected.feeBani,
    headcount: expected.headcount,
    capacity,
  });
  if (!marked.ok) {
    return { ok: false, reason: marked.reason, payment };
  }
  return { ok: true, payment: marked.payment, already: marked.already };
}

/** Verify the Checkout Session with Stripe, then mark Achitat. The query carries only the session id. */
export async function confirmStripeReturn(sessionId: string): Promise<StripeReturnResult> {
  const settled = await settleStripeCheckout(sessionId);
  return toReturnResult(settled);
}

async function readBrowserOrigin(): Promise<string | null> {
  const headerList = await headers();
  return browserOriginFrom(
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "",
    headerList.get("x-forwarded-proto") ?? "",
  );
}

async function expectedCharge(payment: TestPayment): Promise<CheckoutExpectation | null> {
  const trip = await getDeparture(payment.tripId);
  if (!trip || trip.date !== payment.date) {
    return null;
  }
  if (payment.subject === "boarding") {
    if (payment.headcount !== 1) {
      return null;
    }
    const fare = await fareFor(trip, payment.fromStopId, payment.toStopId);
    if (fare === null) {
      return null;
    }
    return expectationFor(payment, fare);
  }

  const request = await readOcasie(payment.subjectId);
  if (!request || request.status !== "accepted" || request.acceptedTripId !== trip.id) {
    return null;
  }
  if (payment.headcount !== request.headcount) {
    return null;
  }
  return expectationFor(payment, payment.amountRon);
}

function expectationFor(payment: TestPayment, fareRon: number): CheckoutExpectation | null {
  if (payment.amountRon !== fareRon) {
    return null;
  }
  const scheduled = paymentFeeBani(fareRon, payment.headcount);
  if (payment.feeBani === null) {
    return {
      amountRon: fareRon,
      feeBani: 0,
      totalBani: fareRon * 100,
      headcount: payment.headcount,
      legacy: true,
    };
  }
  if (payment.feeBani !== scheduled) {
    return null;
  }
  return {
    amountRon: fareRon,
    feeBani: scheduled,
    totalBani: fareRon * 100 + scheduled,
    headcount: payment.headcount,
    legacy: false,
  };
}

function sessionFacts(session: Stripe.Checkout.Session): SessionFacts {
  const intent = session.payment_intent;
  const expanded = typeof intent === "object" && intent !== null;
  return {
    id: session.id,
    livemode: session.livemode,
    mode: session.mode,
    status: session.status,
    paymentStatus: session.payment_status,
    currency: session.currency,
    amountTotal: session.amount_total,
    amountSubtotal: session.amount_subtotal,
    presentmentCurrency: session.presentment_details?.presentment_currency ?? null,
    metadata: stringMetadata(session.metadata),
    connect:
      expanded &&
      (Boolean(intent.application_fee_amount) ||
        Boolean(intent.transfer_data) ||
        Boolean(intent.on_behalf_of)),
    intentReady: expanded,
  };
}

function stringMetadata(metadata: Stripe.Metadata | null): Record<string, string> | null {
  if (!metadata) {
    return null;
  }
  const entries = Object.entries(metadata).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  return Object.fromEntries(entries);
}

function returnLink(payment: TestPayment | undefined): { returnHref: string; returnLabel: string } {
  if (!payment) {
    return { returnHref: "/", returnLabel: "Înapoi la căutare" };
  }
  if (payment.subject === "ocazie") {
    return { returnHref: `/ocasie/${payment.subjectId}`, returnLabel: "Înapoi la ocazie" };
  }
  return { returnHref: `/trips/${payment.tripId}`, returnLabel: "Înapoi la cursă" };
}

function toReturnResult(result: StripeSettleResult): StripeReturnResult {
  const link = returnLink(result.payment ?? undefined);
  if (!result.ok) {
    return { ...unpaidResult(messageForSettle(result.reason)), ...link };
  }
  if (!result.payment.paidAt) {
    return { ...unpaidResult(UNPAID_MESSAGE), ...link };
  }
  return {
    paid: true,
    chargedBani: result.payment.amountRon * 100 + (result.payment.feeBani ?? 0),
    paidAt: result.payment.paidAt,
    message: null,
    returnHref: link.returnHref,
    returnLabel: link.returnLabel,
    revalidateTripId: result.payment.tripId,
    revalidateOcasieId: result.payment.subject === "ocazie" ? result.payment.subjectId : null,
    shareBoardingId: result.payment.subject === "boarding" ? result.payment.subjectId : null,
    paymentId: result.payment.id,
  };
}

function messageForSettle(reason: StripeSettleReason): string {
  if (reason === "unconfigured") {
    return "Stripe nu este configurat. Nu am marcat plata Achitat.";
  }
  if (reason === "stripe") {
    return "Stripe nu a putut fi verificat. Nu am marcat plata Achitat.";
  }
  if (reason === "missing") {
    return "Sesiunea nu corespunde unei plăți salvate. Nu am marcat plata Achitat.";
  }
  if (reason === "expected") {
    return "Sesiunea nu corespunde prețului de pe server. Nu am marcat plata Achitat.";
  }
  if (reason === "missing-trip") {
    return "Cursa nu există. Nu am marcat plata Achitat.";
  }
  if (reason === "full" || reason === "cancelled" || reason === "mismatch") {
    return messageForMark(reason);
  }
  if (reason === "unpaid" || reason === "livemode" || reason === "connect") {
    return messageFor(reason);
  }
  return messageFor("invalid");
}

function unpaidResult(message: string): StripeReturnResult {
  return {
    paid: false,
    chargedBani: null,
    paidAt: null,
    message,
    returnHref: "/",
    returnLabel: "Înapoi la căutare",
    revalidateTripId: null,
    revalidateOcasieId: null,
    shareBoardingId: null,
    paymentId: null,
  };
}

function messageFor(judgement: Exclude<ReturnType<typeof judgeCheckout>, "ok">): string {
  if (judgement === "unpaid") {
    return "Stripe nu a confirmat plata. Statusul rămâne Neachitat.";
  }
  if (judgement === "livemode") {
    return "Sesiunea nu este în test mode. Nu am marcat plata Achitat.";
  }
  if (judgement === "connect") {
    return "Sesiunea nu este o plată simplă. Nu am marcat plata Achitat.";
  }
  if (judgement === "mismatch") {
    return "Sesiunea nu corespunde prețului de pe server. Nu am marcat plata Achitat.";
  }
  return "Sesiunea Stripe nu este validă. Nu am marcat plata Achitat.";
}

function messageForMark(reason: "missing" | "mismatch" | "full" | "cancelled"): string {
  if (reason === "full") {
    return "Nu sunt destule locuri libere. Nu am marcat plata Achitat.";
  }
  if (reason === "cancelled") {
    return "Plata este Anulat. Locurile au fost redate.";
  }
  if (reason === "mismatch") {
    return "Sesiunea nu corespunde prețului de pe server. Nu am marcat plata Achitat.";
  }
  return UNPAID_MESSAGE;
}

function isStripeApiError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const record = error as { type?: unknown; rawType?: unknown; name?: unknown };
  const markers = [record.type, record.rawType, record.name].filter(
    (value): value is string => typeof value === "string",
  );
  return markers.some((value) => value.startsWith("Stripe") || value.endsWith("_error"));
}

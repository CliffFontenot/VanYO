import { headers } from "next/headers";
import Stripe from "stripe";
import { browserOriginFrom } from "@/lib/checkout-origin";
import { getDeparture, tripSeatCapacity } from "@/lib/departures";
import { readOcasie } from "@/lib/ocasii";
import { attachStripeSession, markStripePaymentAchitat, readPayments } from "@/lib/payments";
import { readStripeSecretKey, TestKeyRequiredError } from "@/lib/stripe-key";
import { checkoutSessionCreateParams, safeReturnPath, stripeSuccessUrl } from "@/lib/stripe-session";
import { judgeCheckout, type SessionFacts } from "@/lib/stripe-verify";
import { isStripeSessionId, type TestPayment } from "@/lib/test-payment";

const UNPAID_MESSAGE = "Nu am marcat plata Achitat.";

export type StripeReturnResult = {
  paid: boolean;
  amountRon: number | null;
  paidAt: string | null;
  message: string | null;
  returnHref: string;
  returnLabel: string;
  revalidateTripId: string | null;
  revalidateOcasieId: string | null;
};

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

  const params = checkoutSessionCreateParams({
    paymentId: input.payment.id,
    subject: input.payment.subject,
    subjectId: input.payment.subjectId,
    tripId: input.payment.tripId,
    date: input.payment.date,
    amountRon: input.payment.amountRon,
    headcount: input.payment.headcount,
    productName: input.productName,
    successUrl: stripeSuccessUrl(origin),
    cancelUrl: `${origin}${input.cancelPath}`,
  });

  let session: Stripe.Checkout.Session;
  try {
    const stripe = new Stripe(key);
    session = await stripe.checkout.sessions.create(params, {
      idempotencyKey: `drum-bun-${input.payment.id}-${input.payment.amountRon}-${input.payment.headcount}`,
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

/** Verify the Checkout Session with Stripe, then mark Achitat. The query carries only the session id. */
export async function confirmStripeReturn(sessionId: string): Promise<StripeReturnResult> {
  const key = readStripeSecretKey();
  if (!key) {
    return unpaidResult("Stripe nu este configurat. Nu am marcat plata Achitat.");
  }
  if (!isStripeSessionId(sessionId)) {
    return unpaidResult("Sesiunea Stripe nu este validă. Nu am marcat plata Achitat.");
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
    return unpaidResult("Stripe nu a putut fi verificat. Nu am marcat plata Achitat.");
  }

  const facts = sessionFacts(session);
  const payments = await readPayments();
  const payment = payments.find((item) => item.id === facts.metadata?.paymentId);
  const returnHref = returnLink(payment);

  if (!payment || payment.stripeSessionId !== facts.id) {
    return { ...unpaidResult("Sesiunea nu corespunde unei plăți salvate. Nu am marcat plata Achitat."), ...returnHref };
  }

  const expected = await expectedCharge(payment);
  if (!expected) {
    return { ...unpaidResult("Sesiunea nu corespunde prețului de pe server. Nu am marcat plata Achitat."), ...returnHref };
  }

  const judgement = judgeCheckout(facts, payment, expected);
  if (judgement !== "ok") {
    return { ...unpaidResult(messageFor(judgement)), ...returnHref };
  }

  const capacity = await tripSeatCapacity(payment.tripId);
  if (capacity === null) {
    return { ...unpaidResult("Cursa nu există. Nu am marcat plata Achitat."), ...returnHref };
  }

  const marked = await markStripePaymentAchitat({
    paymentId: payment.id,
    sessionId: facts.id,
    amountRon: expected.amountRon,
    headcount: expected.headcount,
    capacity,
  });
  if (!marked.ok) {
    return { ...unpaidResult(messageForMark(marked.reason)), ...returnHref };
  }
  if (!marked.payment.paidAt) {
    return { ...unpaidResult(UNPAID_MESSAGE), ...returnHref };
  }

  return {
    paid: true,
    amountRon: marked.payment.amountRon,
    paidAt: marked.payment.paidAt,
    message: null,
    returnHref: returnHref.returnHref,
    returnLabel: returnHref.returnLabel,
    revalidateTripId: marked.payment.tripId,
    revalidateOcasieId: marked.payment.subject === "ocazie" ? marked.payment.subjectId : null,
  };
}

async function readBrowserOrigin(): Promise<string | null> {
  const headerList = await headers();
  return browserOriginFrom(
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "",
    headerList.get("x-forwarded-proto") ?? "",
  );
}

async function expectedCharge(payment: TestPayment): Promise<{ amountRon: number; headcount: number } | null> {
  const trip = await getDeparture(payment.tripId);
  if (!trip || trip.date !== payment.date) {
    return null;
  }
  if (payment.subject === "boarding") {
    if (payment.headcount !== 1 || payment.amountRon !== trip.priceRon) {
      return null;
    }
    return { amountRon: trip.priceRon, headcount: 1 };
  }

  const request = await readOcasie(payment.subjectId);
  if (!request || request.status !== "accepted" || request.acceptedTripId !== trip.id) {
    return null;
  }
  if (payment.headcount !== request.headcount) {
    return null;
  }
  return { amountRon: payment.amountRon, headcount: request.headcount };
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

function unpaidResult(message: string): StripeReturnResult {
  return {
    paid: false,
    amountRon: null,
    paidAt: null,
    message,
    returnHref: "/",
    returnLabel: "Înapoi la căutare",
    revalidateTripId: null,
    revalidateOcasieId: null,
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

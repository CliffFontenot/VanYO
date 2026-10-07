import { isIsoDate } from "@/lib/format";

/** TEST ledger. Stripe Checkout, when configured, is test mode only and never a payout. */
export const TEST_PAYMENT_LABEL = "TEST" as const;
export const STRIPE_TEST_MODE_LABEL = "TEST MODE" as const;
export const PAID_STATUS = "Achitat (test)" as const;
export const UNPAID_STATUS = "Neachitat" as const;
export const CANCELLED_STATUS = "Anulat" as const;

export const PAYMENT_SUBJECTS = ["boarding", "ocazie"] as const;
export type PaymentSubject = (typeof PAYMENT_SUBJECTS)[number];

export type StoredPaymentStatus =
  | typeof PAID_STATUS
  | typeof CANCELLED_STATUS
  | typeof UNPAID_STATUS;
export type ShownPaymentStatus = typeof PAID_STATUS | typeof UNPAID_STATUS;

export const OCASIE_DEFAULT_RON = 15;
export const PAYMENT_RON_MAX = 999;

const PAYMENT_ID_PATTERN =
  /^pay-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BOARDING_ID_PATTERN =
  /^board-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OCASIE_ID_PATTERN =
  /^ocazie-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;
const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const STRIPE_SESSION_ID_PATTERN = /^cs_test_[A-Za-z0-9]{8,200}$/;
const STOP_ID_PATTERN = /^[a-z0-9-]{1,80}$/;

export type TestPayment = {
  id: string;
  label: typeof TEST_PAYMENT_LABEL;
  subject: PaymentSubject;
  subjectId: string;
  tripId: string;
  date: string;
  /** Ticket fare, whole RON. The booking fee is feeBani, not part of this number. */
  amountRon: number;
  /**
   * Booking fee actually charged, in bani.
   * Null on payments made before the fee was collected.
   */
  feeBani: number | null;
  headcount: number;
  status: StoredPaymentStatus;
  paidAt: string | null;
  cancelledAt: string | null;
  /** Checkout Session id. Null on the local TEST path and before a session exists. */
  stripeSessionId: string | null;
  /** Null on older rows and on ocazie: the payment covers the whole trip. */
  fromStopId: string | null;
  /** Null means the rider stays on until the end of the trip. */
  toStopId: string | null;
};

export function isStripeSessionId(value: string): boolean {
  return STRIPE_SESSION_ID_PATTERN.test(value);
}

export function isPaymentId(value: string): boolean {
  return PAYMENT_ID_PATTERN.test(value);
}

export function isPaymentSubject(value: string): value is PaymentSubject {
  return (PAYMENT_SUBJECTS as readonly string[]).includes(value);
}

export function parsePaymentRon(value: string): number | null {
  const text = value.trim();
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const amount = Number(text);
  if (!Number.isInteger(amount) || amount < 1 || amount > PAYMENT_RON_MAX) {
    return null;
  }
  return amount;
}

export function isPaymentHeadcount(subject: PaymentSubject, value: number): boolean {
  if (!Number.isInteger(value) || value < 1) {
    return false;
  }
  if (subject === "boarding") {
    return value === 1;
  }
  return value <= 8;
}

export function paidRecordFor(
  payments: readonly TestPayment[],
  subject: PaymentSubject,
  subjectId: string,
): TestPayment | undefined {
  return payments.find(
    (payment) =>
      payment.subject === subject &&
      payment.subjectId === subjectId &&
      payment.status === PAID_STATUS,
  );
}

/**
 * Sum of Achitat (test) ticket fares for one departure.
 * The VanYO booking fee is excluded. A later 3% driver share uses this fare, not the fee.
 * Anulat and Neachitat contribute nothing.
 */
export function paidRonForTrip(
  payments: readonly TestPayment[],
  tripId: string,
  date: string,
): number {
  return payments.reduce((sum, payment) => {
    if (payment.status !== PAID_STATUS || payment.label !== TEST_PAYMENT_LABEL) {
      return sum;
    }
    if (payment.tripId !== tripId || payment.date !== date) {
      return sum;
    }
    return sum + payment.amountRon;
  }, 0);
}

export function paidHeadcountForTrip(
  payments: readonly TestPayment[],
  tripId: string,
  date: string,
  except?: { subject: PaymentSubject; subjectId: string },
): number {
  return payments.reduce((sum, payment) => {
    if (payment.status !== PAID_STATUS || payment.label !== TEST_PAYMENT_LABEL) {
      return sum;
    }
    if (payment.tripId !== tripId || payment.date !== date) {
      return sum;
    }
    if (
      except &&
      payment.subject === except.subject &&
      payment.subjectId === except.subjectId
    ) {
      return sum;
    }
    return sum + payment.headcount;
  }, 0);
}

export function seatsAfterPayments(
  capacity: number,
  payments: readonly TestPayment[],
  tripId: string,
  date: string,
): number {
  const used = paidHeadcountForTrip(payments, tripId, date);
  return Math.max(0, capacity - used);
}

export function isStoredTestPayment(value: unknown): value is TestPayment {
  if (!isRecord(value)) {
    return false;
  }
  const {
    id,
    label,
    subject,
    subjectId,
    tripId,
    date,
    amountRon,
    feeBani,
    headcount,
    status,
    paidAt,
    cancelledAt,
    stripeSessionId,
    fromStopId,
    toStopId,
  } = value;
  if (typeof id !== "string" || !PAYMENT_ID_PATTERN.test(id)) {
    return false;
  }
  if (label !== TEST_PAYMENT_LABEL) {
    return false;
  }
  if (typeof subject !== "string" || !isPaymentSubject(subject)) {
    return false;
  }
  if (typeof subjectId !== "string" || !subjectIdMatches(subject, subjectId)) {
    return false;
  }
  if (typeof tripId !== "string" || !TRIP_ID_PATTERN.test(tripId)) {
    return false;
  }
  if (typeof date !== "string" || !isIsoDate(date)) {
    return false;
  }
  if (typeof amountRon !== "number" || parsePaymentRon(String(amountRon)) !== amountRon) {
    return false;
  }
  if (!isFeeBani(feeBani)) {
    return false;
  }
  if (typeof headcount !== "number" || !isPaymentHeadcount(subject, headcount)) {
    return false;
  }
  if (!isSessionField(stripeSessionId)) {
    return false;
  }
  if (!isStopField(fromStopId) || !isStopField(toStopId)) {
    return false;
  }
  if (status === UNPAID_STATUS) {
    return paidAt === null && cancelledAt === null;
  }
  if (status !== PAID_STATUS && status !== CANCELLED_STATUS) {
    return false;
  }
  if (typeof paidAt !== "string" || !isIsoInstant(paidAt)) {
    return false;
  }
  if (status === PAID_STATUS) {
    return cancelledAt === null;
  }
  return typeof cancelledAt === "string" && isIsoInstant(cancelledAt);
}

/** Accept a ledger row. Older rows omit stripeSessionId and are treated as local TEST. */
export function storedTestPayment(value: unknown): TestPayment | null {
  if (!isRecord(value)) {
    return null;
  }
  const candidate = {
    id: value.id,
    label: value.label,
    subject: value.subject,
    subjectId: value.subjectId,
    tripId: value.tripId,
    date: value.date,
    amountRon: value.amountRon,
    feeBani: value.feeBani === undefined ? null : value.feeBani,
    headcount: value.headcount,
    status: value.status,
    paidAt: value.paidAt,
    cancelledAt: value.cancelledAt,
    stripeSessionId: value.stripeSessionId === undefined ? null : value.stripeSessionId,
    fromStopId: value.fromStopId === undefined ? null : value.fromStopId,
    toStopId: value.toStopId === undefined ? null : value.toStopId,
  };
  return isStoredTestPayment(candidate) ? candidate : null;
}

function subjectIdMatches(subject: PaymentSubject, subjectId: string): boolean {
  if (subject === "boarding") {
    return BOARDING_ID_PATTERN.test(subjectId);
  }
  return OCASIE_ID_PATTERN.test(subjectId);
}

function isFeeBani(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 20000);
}

function isSessionField(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && isStripeSessionId(value));
}

function isStopField(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && STOP_ID_PATTERN.test(value));
}

function isIsoInstant(value: string): boolean {
  return ISO_INSTANT_PATTERN.test(value) && new Date(value).toISOString() === value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

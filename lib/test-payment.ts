import { isIsoDate } from "@/lib/format";

/** Local TEST ledger. Never a card charge or a payout. */
export const TEST_PAYMENT_LABEL = "TEST" as const;
export const PAID_STATUS = "Achitat (test)" as const;
export const UNPAID_STATUS = "Neachitat" as const;
export const CANCELLED_STATUS = "Anulat" as const;

export const PAYMENT_SUBJECTS = ["boarding", "ocazie"] as const;
export type PaymentSubject = (typeof PAYMENT_SUBJECTS)[number];

export type StoredPaymentStatus = typeof PAID_STATUS | typeof CANCELLED_STATUS;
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

export type TestPayment = {
  id: string;
  label: typeof TEST_PAYMENT_LABEL;
  subject: PaymentSubject;
  subjectId: string;
  tripId: string;
  date: string;
  amountRon: number;
  headcount: number;
  status: StoredPaymentStatus;
  paidAt: string;
  cancelledAt: string | null;
};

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
    headcount,
    status,
    paidAt,
    cancelledAt,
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
  if (typeof headcount !== "number" || !isPaymentHeadcount(subject, headcount)) {
    return false;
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

function subjectIdMatches(subject: PaymentSubject, subjectId: string): boolean {
  if (subject === "boarding") {
    return BOARDING_ID_PATTERN.test(subjectId);
  }
  return OCASIE_ID_PATTERN.test(subjectId);
}

function isIsoInstant(value: string): boolean {
  return ISO_INSTANT_PATTERN.test(value) && new Date(value).toISOString() === value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

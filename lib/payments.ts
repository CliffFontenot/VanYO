import { connection } from "next/server";
import { query, transaction, type Tx } from "@/lib/db";
import { storedReferralCode } from "@/lib/referral";
import {
  CANCELLED_STATUS,
  PAID_STATUS,
  TEST_PAYMENT_LABEL,
  UNPAID_STATUS,
  isPaymentHeadcount,
  isStoredTestPayment,
  isStripeSessionId,
  parsePaymentRon,
  storedTestPayment,
  type PaymentSubject,
  type TestPayment,
} from "@/lib/test-payment";

export type SavePaymentResult =
  | { ok: true; payment: TestPayment }
  | { ok: false; reason: "full" };

export type UnpaidCheckoutResult =
  | { ok: true; payment: TestPayment }
  | { ok: false; reason: "full" }
  | { ok: false; reason: "paid"; payment: TestPayment };

export type MarkStripeResult =
  | { ok: true; payment: TestPayment; already: boolean }
  | { ok: false; reason: "missing" | "mismatch" | "full" | "cancelled" };

type PaymentRow = {
  id: string;
  label: string;
  subject: string;
  subject_id: string;
  trip_id: string;
  trip_date: string;
  amount_ron: number;
  headcount: number;
  status: string;
  paid_at: string | null;
  cancelled_at: string | null;
  stripe_session_id: string | null;
};

export async function readPayments(): Promise<TestPayment[]> {
  await connection();
  const rows = await query(
    (sql) => sql<PaymentRow[]>`
      SELECT
        id, label, subject, subject_id, trip_id, trip_date, amount_ron, headcount,
        status, paid_at, cancelled_at, stripe_session_id
      FROM payments
      ORDER BY id
    `,
  );
  const bySubject = new Map<string, TestPayment>();
  for (const row of rows) {
    const payment = toPayment(row);
    if (!payment) {
      continue;
    }
    bySubject.set(`${payment.subject}:${payment.subjectId}`, payment);
  }
  return [...bySubject.values()];
}

export function paymentsFromJson(raw: string): TestPayment[] {
  return parsePayments(raw);
}

export async function saveTestPayment(input: {
  subject: PaymentSubject;
  subjectId: string;
  tripId: string;
  date: string;
  amountRon: number;
  headcount: number;
  capacity: number;
  referralCode?: string | null;
}): Promise<SavePaymentResult> {
  assertPaymentInput(input);
  const referralCode = await storedReferralCode(input.referralCode);

  return transaction(async (tx) => {
    await lockTripSeats(tx, input.tripId);
    const current = await paymentBySubject(tx, input.subject, input.subjectId);
    const except = { subject: input.subject, subjectId: input.subjectId };
    const taken = await paidHeadcount(tx, input.tripId, input.date, except);
    if (taken + input.headcount > input.capacity) {
      return { ok: false, reason: "full" };
    }

    const payment: TestPayment = {
      id: current?.id ?? `pay-${crypto.randomUUID()}`,
      label: TEST_PAYMENT_LABEL,
      subject: input.subject,
      subjectId: input.subjectId,
      tripId: input.tripId,
      date: input.date,
      amountRon: input.amountRon,
      headcount: input.headcount,
      status: PAID_STATUS,
      paidAt: new Date().toISOString(),
      cancelledAt: null,
      stripeSessionId: null,
    };
    if (!isStoredTestPayment(payment)) {
      throw new Error("Payment is invalid.");
    }
    await writePayment(tx, payment, Boolean(current), referralCode);
    return { ok: true, payment };
  });
}

/** Neachitat row for Stripe. Seats stay put until the success page marks Achitat. */
export async function saveUnpaidCheckout(input: {
  subject: PaymentSubject;
  subjectId: string;
  tripId: string;
  date: string;
  amountRon: number;
  headcount: number;
  capacity: number;
  referralCode?: string | null;
}): Promise<UnpaidCheckoutResult> {
  assertPaymentInput(input);
  const referralCode = await storedReferralCode(input.referralCode);

  return transaction(async (tx) => {
    await lockTripSeats(tx, input.tripId);
    const current = await paymentBySubject(tx, input.subject, input.subjectId);
    if (current?.status === PAID_STATUS) {
      return { ok: false, reason: "paid", payment: current };
    }

    const except = { subject: input.subject, subjectId: input.subjectId };
    const taken = await paidHeadcount(tx, input.tripId, input.date, except);
    if (taken + input.headcount > input.capacity) {
      return { ok: false, reason: "full" };
    }

    const sameDraft =
      current?.status === UNPAID_STATUS &&
      current.tripId === input.tripId &&
      current.date === input.date &&
      current.amountRon === input.amountRon &&
      current.headcount === input.headcount;
    const payment: TestPayment = {
      id: current?.id ?? `pay-${crypto.randomUUID()}`,
      label: TEST_PAYMENT_LABEL,
      subject: input.subject,
      subjectId: input.subjectId,
      tripId: input.tripId,
      date: input.date,
      amountRon: input.amountRon,
      headcount: input.headcount,
      status: UNPAID_STATUS,
      paidAt: null,
      cancelledAt: null,
      stripeSessionId: sameDraft ? current.stripeSessionId : null,
    };
    if (!isStoredTestPayment(payment)) {
      throw new Error("Payment is invalid.");
    }
    await writePayment(tx, payment, Boolean(current), referralCode);
    return { ok: true, payment };
  });
}

export async function attachStripeSession(
  paymentId: string,
  sessionId: string,
): Promise<TestPayment | null> {
  if (!isStripeSessionId(sessionId)) {
    return null;
  }

  return transaction(async (tx) => {
    const existing = await paymentById(tx, paymentId);
    if (!existing) {
      return null;
    }
    await lockTripSeats(tx, existing.tripId);
    const current = await paymentByIdForUpdate(tx, paymentId);
    if (!current || current.status !== UNPAID_STATUS) {
      return null;
    }
    const payment: TestPayment = {
      ...current,
      label: TEST_PAYMENT_LABEL,
      stripeSessionId: sessionId,
    };
    if (!isStoredTestPayment(payment)) {
      throw new Error("Payment is invalid.");
    }
    await writePayment(tx, payment, true, null);
    return payment;
  });
}

/**
 * Flip Neachitat to Achitat once. amountRon is the amount Stripe charged, already
 * checked against the server expectation. A second call for the same session does nothing.
 */
export async function markStripePaymentAchitat(input: {
  paymentId: string;
  sessionId: string;
  amountRon: number;
  headcount: number;
  capacity: number;
}): Promise<MarkStripeResult> {
  if (
    !isStripeSessionId(input.sessionId) ||
    parsePaymentRon(String(input.amountRon)) !== input.amountRon ||
    !Number.isInteger(input.capacity) ||
    input.capacity < 0
  ) {
    return { ok: false, reason: "mismatch" };
  }

  return transaction(async (tx) => {
    const existing = await paymentById(tx, input.paymentId);
    if (!existing) {
      return { ok: false, reason: "missing" };
    }
    await lockTripSeats(tx, existing.tripId);
    const current = await paymentByIdForUpdate(tx, input.paymentId);
    if (!current) {
      return { ok: false, reason: "missing" };
    }
    if (current.stripeSessionId !== input.sessionId) {
      return { ok: false, reason: "mismatch" };
    }
    // Already Achitat for this session: do not write again, so the seat drops once.
    if (current.status === PAID_STATUS) {
      return { ok: true, payment: current, already: true };
    }
    if (current.status === CANCELLED_STATUS) {
      return { ok: false, reason: "cancelled" };
    }
    if (current.amountRon !== input.amountRon || current.headcount !== input.headcount) {
      return { ok: false, reason: "mismatch" };
    }

    const taken = await paidHeadcount(tx, current.tripId, current.date, {
      subject: current.subject,
      subjectId: current.subjectId,
    });
    if (taken + current.headcount > input.capacity) {
      return { ok: false, reason: "full" };
    }

    const payment: TestPayment = {
      ...current,
      label: TEST_PAYMENT_LABEL,
      amountRon: input.amountRon,
      status: PAID_STATUS,
      paidAt: new Date().toISOString(),
      cancelledAt: null,
    };
    if (!isStoredTestPayment(payment)) {
      throw new Error("Payment is invalid.");
    }
    await writePayment(tx, payment, true, null);
    return { ok: true, payment, already: false };
  });
}

export async function cancelTestPaymentRecord(
  paymentId: string,
  tripId: string,
  date: string,
): Promise<{ ok: true; payment: TestPayment } | { ok: false; reason: "missing" | "already" }> {
  return transaction(async (tx) => {
    await lockTripSeats(tx, tripId);
    const current = await paymentByIdForUpdate(tx, paymentId);
    if (!current || current.tripId !== tripId || current.date !== date) {
      return { ok: false, reason: "missing" };
    }
    if (current.status === CANCELLED_STATUS) {
      return { ok: false, reason: "already" };
    }
    if (current.status !== PAID_STATUS) {
      return { ok: false, reason: "missing" };
    }
    const payment: TestPayment = {
      ...current,
      label: TEST_PAYMENT_LABEL,
      status: CANCELLED_STATUS,
      cancelledAt: new Date().toISOString(),
    };
    if (!isStoredTestPayment(payment)) {
      throw new Error("Payment is invalid.");
    }
    await writePayment(tx, payment, true, null);
    return { ok: true, payment };
  });
}

/**
 * One payment write at a time, same as the old file queue. The trip row lock
 * keeps a seat count from changing while two bookings read it.
 */
async function lockTripSeats(tx: Tx, tripId: string): Promise<void> {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${"drum-bun-payments"}), hashtext(${"ledger"}))`;
  await tx`SELECT id FROM trips WHERE id = ${tripId} FOR UPDATE`;
}

async function paidHeadcount(
  tx: Tx,
  tripId: string,
  date: string,
  except?: { subject: PaymentSubject; subjectId: string },
): Promise<number> {
  const subject = except?.subject ?? "";
  const subjectId = except?.subjectId ?? "";
  const rows = await tx<{ taken: number }[]>`
    SELECT COALESCE(SUM(headcount), 0)::int AS taken
    FROM payments
    WHERE trip_id = ${tripId}
      AND trip_date = ${date}
      AND status = ${PAID_STATUS}
      AND label = ${TEST_PAYMENT_LABEL}
      AND NOT (subject = ${subject} AND subject_id = ${subjectId})
  `;
  return Number(rows[0]?.taken ?? 0);
}

async function paymentBySubject(
  tx: Tx,
  subject: PaymentSubject,
  subjectId: string,
): Promise<TestPayment | null> {
  const rows = await tx<PaymentRow[]>`
    SELECT
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, headcount,
      status, paid_at, cancelled_at, stripe_session_id
    FROM payments
    WHERE subject = ${subject} AND subject_id = ${subjectId}
    FOR UPDATE
  `;
  return rows[0] ? requiredPayment(rows[0]) : null;
}

async function paymentById(tx: Tx, id: string): Promise<TestPayment | null> {
  const rows = await tx<PaymentRow[]>`
    SELECT
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, headcount,
      status, paid_at, cancelled_at, stripe_session_id
    FROM payments
    WHERE id = ${id}
  `;
  return rows[0] ? requiredPayment(rows[0]) : null;
}

async function paymentByIdForUpdate(tx: Tx, id: string): Promise<TestPayment | null> {
  const rows = await tx<PaymentRow[]>`
    SELECT
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, headcount,
      status, paid_at, cancelled_at, stripe_session_id
    FROM payments
    WHERE id = ${id}
    FOR UPDATE
  `;
  return rows[0] ? requiredPayment(rows[0]) : null;
}

async function writePayment(
  tx: Tx,
  payment: TestPayment,
  exists: boolean,
  referralCode: string | null,
): Promise<void> {
  if (exists) {
    await tx`
      UPDATE payments SET
        label = ${payment.label},
        trip_id = ${payment.tripId},
        trip_date = ${payment.date},
        amount_ron = ${payment.amountRon},
        headcount = ${payment.headcount},
        status = ${payment.status},
        paid_at = ${payment.paidAt},
        cancelled_at = ${payment.cancelledAt},
        stripe_session_id = ${payment.stripeSessionId},
        referral_code = COALESCE(referral_code, ${referralCode})
      WHERE id = ${payment.id}
    `;
    return;
  }
  await tx`
    INSERT INTO payments (
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, headcount,
      status, paid_at, cancelled_at, stripe_session_id, referral_code
    ) VALUES (
      ${payment.id}, ${payment.label}, ${payment.subject}, ${payment.subjectId},
      ${payment.tripId}, ${payment.date}, ${payment.amountRon}, ${payment.headcount},
      ${payment.status}, ${payment.paidAt}, ${payment.cancelledAt}, ${payment.stripeSessionId},
      ${referralCode}
    )
  `;
}

function requiredPayment(row: PaymentRow): TestPayment {
  const payment = toPayment(row);
  if (!payment) {
    throw new Error("Payment is invalid.");
  }
  return payment;
}

function toPayment(row: PaymentRow): TestPayment | null {
  return storedTestPayment({
    id: row.id,
    label: row.label,
    subject: row.subject,
    subjectId: row.subject_id,
    tripId: row.trip_id,
    date: row.trip_date,
    amountRon: row.amount_ron,
    headcount: row.headcount,
    status: row.status,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    stripeSessionId: row.stripe_session_id,
  });
}

function parsePayments(raw: string): TestPayment[] {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || parsed.label !== TEST_PAYMENT_LABEL || !Array.isArray(parsed.payments)) {
    throw new Error("Payments file must be a TEST ledger.");
  }
  const bySubject = new Map<string, TestPayment>();
  for (const item of parsed.payments) {
    const payment = storedTestPayment(item);
    if (!payment) {
      continue;
    }
    bySubject.set(`${payment.subject}:${payment.subjectId}`, payment);
  }
  return [...bySubject.values()];
}

function assertPaymentInput(input: {
  subject: PaymentSubject;
  headcount: number;
  amountRon: number;
  capacity: number;
}): void {
  if (
    !isPaymentHeadcount(input.subject, input.headcount) ||
    parsePaymentRon(String(input.amountRon)) !== input.amountRon ||
    !Number.isInteger(input.capacity) ||
    input.capacity < 0
  ) {
    throw new Error("Payment is invalid.");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

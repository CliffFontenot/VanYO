import { connection } from "next/server";
import { paymentFeeBani } from "@/lib/booking-fee";
import { query, transaction, type Tx } from "@/lib/db";
import { isRiderKey } from "@/lib/rider-key";
import { storedReferralCode } from "@/lib/referral";
import { routeStops } from "@/lib/route-stops";
import { holdFromPayment, occupancyOn } from "@/lib/segment-seats";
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
  fee_bani: number | null;
  headcount: number;
  status: string;
  paid_at: string | null;
  cancelled_at: string | null;
  stripe_session_id: string | null;
  from_stop_id: string | null;
  to_stop_id: string | null;
};

export async function readPayments(): Promise<TestPayment[]> {
  await connection();
  const rows = await query(
    (sql) => sql<PaymentRow[]>`
      SELECT
        id, label, subject, subject_id, trip_id, trip_date, amount_ron, fee_bani, headcount,
        status, paid_at, cancelled_at, stripe_session_id, from_stop_id, to_stop_id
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
  fromStopId?: string | null;
  toStopId?: string | null;
  riderKey?: string | null;
}): Promise<SavePaymentResult> {
  const stops = paymentStops(input.fromStopId, input.toStopId);
  assertPaymentInput(input);
  const referralCode = await storedReferralCode(input.referralCode);
  const riderKey = cleanRiderKey(input.riderKey);

  return transaction(async (tx) => {
    await lockTripSeats(tx, input.tripId);
    const current = await paymentBySubject(tx, input.subject, input.subjectId);
    const except = { subject: input.subject, subjectId: input.subjectId };
    const taken = await takenOnSegment(tx, input.tripId, input.date, stops.fromStopId, stops.toStopId, except);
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
      feeBani: paymentFeeBani(input.amountRon, input.headcount),
      headcount: input.headcount,
      status: PAID_STATUS,
      paidAt: new Date().toISOString(),
      cancelledAt: null,
      stripeSessionId: null,
      fromStopId: stops.fromStopId,
      toStopId: stops.toStopId,
    };
    if (!isStoredTestPayment(payment)) {
      throw new Error("Payment is invalid.");
    }
    await writePayment(tx, payment, Boolean(current), referralCode, riderKey);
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
  fromStopId?: string | null;
  toStopId?: string | null;
  riderKey?: string | null;
}): Promise<UnpaidCheckoutResult> {
  const stops = paymentStops(input.fromStopId, input.toStopId);
  assertPaymentInput(input);
  const referralCode = await storedReferralCode(input.referralCode);
  const riderKey = cleanRiderKey(input.riderKey);

  return transaction(async (tx) => {
    await lockTripSeats(tx, input.tripId);
    const current = await paymentBySubject(tx, input.subject, input.subjectId);
    if (current?.status === PAID_STATUS) {
      return { ok: false, reason: "paid", payment: current };
    }

    const except = { subject: input.subject, subjectId: input.subjectId };
    const taken = await takenOnSegment(tx, input.tripId, input.date, stops.fromStopId, stops.toStopId, except);
    if (taken + input.headcount > input.capacity) {
      return { ok: false, reason: "full" };
    }

    const sameDraft =
      current?.status === UNPAID_STATUS &&
      current.tripId === input.tripId &&
      current.date === input.date &&
      current.amountRon === input.amountRon &&
      current.feeBani === paymentFeeBani(input.amountRon, input.headcount) &&
      current.headcount === input.headcount &&
      current.fromStopId === stops.fromStopId &&
      current.toStopId === stops.toStopId;
    const payment: TestPayment = {
      id: current?.id ?? `pay-${crypto.randomUUID()}`,
      label: TEST_PAYMENT_LABEL,
      subject: input.subject,
      subjectId: input.subjectId,
      tripId: input.tripId,
      date: input.date,
      amountRon: input.amountRon,
      feeBani: paymentFeeBani(input.amountRon, input.headcount),
      headcount: input.headcount,
      status: UNPAID_STATUS,
      paidAt: null,
      cancelledAt: null,
      stripeSessionId: sameDraft ? current.stripeSessionId : null,
      fromStopId: stops.fromStopId,
      toStopId: stops.toStopId,
    };
    if (!isStoredTestPayment(payment)) {
      throw new Error("Payment is invalid.");
    }
    await writePayment(tx, payment, Boolean(current), referralCode, riderKey);
    return { ok: true, payment };
  });
}

const CARD_BRAND_PATTERN = /^[a-z0-9 _-]{1,24}$/i;
const CARD_LAST4_PATTERN = /^\d{4}$/;

/** Last four digits only. Never a full card number. */
export async function savePaymentCard(
  paymentId: string,
  brand: string,
  last4: string,
): Promise<void> {
  const cleanBrand = brand.trim().toLowerCase();
  if (!CARD_BRAND_PATTERN.test(cleanBrand) || !CARD_LAST4_PATTERN.test(last4)) {
    return;
  }
  await query(
    (sql) => sql`
      UPDATE payments
      SET card_brand = ${cleanBrand}, card_last4 = ${last4}
      WHERE id = ${paymentId}
        AND (card_last4 IS NULL OR card_last4 = ${last4})
    `,
  );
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
    await writePayment(tx, payment, true, null, null);
    return payment;
  });
}

/**
 * Flip Neachitat to Achitat once. amountRon is the ticket fare and feeBani is the
 * booking fee, already checked against the Stripe total. A second call for the same session does nothing.
 */
export async function markStripePaymentAchitat(input: {
  paymentId: string;
  sessionId: string;
  amountRon: number;
  feeBani: number | null;
  headcount: number;
  capacity: number;
}): Promise<MarkStripeResult> {
  if (
    !isStripeSessionId(input.sessionId) ||
    parsePaymentRon(String(input.amountRon)) !== input.amountRon ||
    !isStoredFeeBani(input.feeBani) ||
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
    if (
      current.amountRon !== input.amountRon ||
      current.feeBani !== input.feeBani ||
      current.headcount !== input.headcount
    ) {
      return { ok: false, reason: "mismatch" };
    }

    const taken = await takenOnSegment(
      tx,
      current.tripId,
      current.date,
      current.fromStopId,
      current.toStopId,
      { subject: current.subject, subjectId: current.subjectId },
    );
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
    await writePayment(tx, payment, true, null, null);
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
    await writePayment(tx, payment, true, null, null);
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

/**
 * Busiest leg on the requested segment, inside the seat lock.
 * A payment with no stops uses its boarding and rides to the end, or the whole trip.
 */
async function takenOnSegment(
  tx: Tx,
  tripId: string,
  date: string,
  fromStopId: string | null,
  toStopId: string | null,
  except?: { subject: PaymentSubject; subjectId: string },
): Promise<number> {
  const subject = except?.subject ?? "";
  const subjectId = except?.subjectId ?? "";
  const stopIds = await itineraryStopIds(tx, tripId);
  const paymentRows = await tx<PaymentRow[]>`
    SELECT
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, fee_bani, headcount,
      status, paid_at, cancelled_at, stripe_session_id, from_stop_id, to_stop_id
    FROM payments
    WHERE trip_id = ${tripId}
      AND trip_date = ${date}
      AND status = ${PAID_STATUS}
      AND label = ${TEST_PAYMENT_LABEL}
      AND NOT (subject = ${subject} AND subject_id = ${subjectId})
  `;
  const boardingRows = await tx<{ id: string; stop_id: string; to_stop_id: string | null }[]>`
    SELECT id, stop_id, to_stop_id
    FROM boardings
    WHERE trip_id = ${tripId} AND trip_date = ${date}
  `;
  const boardings = new Map(
    boardingRows.map((row) => [row.id, { id: row.id, stopId: row.stop_id, toStopId: row.to_stop_id }]),
  );
  const holds = paymentRows.flatMap((row) => {
    const payment = toPayment(row);
    return payment ? [holdFromPayment(payment, boardings.get(payment.subjectId))] : [];
  });
  if (stopIds.length < 2) {
    return holds.reduce((sum, hold) => sum + hold.headcount, 0);
  }
  const used = occupancyOn(stopIds, holds, fromStopId, toStopId);
  if (used === null) {
    return Number.MAX_SAFE_INTEGER;
  }
  return used;
}

async function itineraryStopIds(tx: Tx, tripId: string): Promise<string[]> {
  const [trip] = await tx<{
    from_stop_id: string;
    to_stop_id: string;
    departure_id: string | null;
    route_id: string | null;
  }[]>`
    SELECT from_stop_id, to_stop_id, departure_id, route_id
    FROM trips
    WHERE id = ${tripId}
  `;
  if (!trip) {
    return [];
  }
  if (trip.departure_id) {
    const rows = await tx<{ stop_id: string }[]>`
      SELECT stop_id
      FROM driver_departure_stops
      WHERE departure_id = ${trip.departure_id}
      ORDER BY position
    `;
    if (rows.length >= 2) {
      return rows.map((row) => row.stop_id);
    }
  }
  if (trip.route_id) {
    const rows = await tx<{ stop_id: string }[]>`
      SELECT stop_id
      FROM driver_route_stops
      WHERE route_id = ${trip.route_id}
      ORDER BY position
    `;
    if (rows.length >= 2) {
      return rows.map((row) => row.stop_id);
    }
  }
  return routeStops(trip.from_stop_id, trip.to_stop_id).map((stop) => stop.id);
}

async function paymentBySubject(
  tx: Tx,
  subject: PaymentSubject,
  subjectId: string,
): Promise<TestPayment | null> {
  const rows = await tx<PaymentRow[]>`
    SELECT
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, fee_bani, headcount,
      status, paid_at, cancelled_at, stripe_session_id, from_stop_id, to_stop_id
    FROM payments
    WHERE subject = ${subject} AND subject_id = ${subjectId}
    FOR UPDATE
  `;
  return rows[0] ? requiredPayment(rows[0]) : null;
}

async function paymentById(tx: Tx, id: string): Promise<TestPayment | null> {
  const rows = await tx<PaymentRow[]>`
    SELECT
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, fee_bani, headcount,
      status, paid_at, cancelled_at, stripe_session_id, from_stop_id, to_stop_id
    FROM payments
    WHERE id = ${id}
  `;
  return rows[0] ? requiredPayment(rows[0]) : null;
}

async function paymentByIdForUpdate(tx: Tx, id: string): Promise<TestPayment | null> {
  const rows = await tx<PaymentRow[]>`
    SELECT
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, fee_bani, headcount,
      status, paid_at, cancelled_at, stripe_session_id, from_stop_id, to_stop_id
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
  riderKey: string | null,
): Promise<void> {
  if (exists) {
    await tx`
      UPDATE payments SET
        label = ${payment.label},
        trip_id = ${payment.tripId},
        trip_date = ${payment.date},
        amount_ron = ${payment.amountRon},
        fee_bani = ${payment.feeBani},
        headcount = ${payment.headcount},
        status = ${payment.status},
        paid_at = ${payment.paidAt},
        cancelled_at = ${payment.cancelledAt},
        stripe_session_id = ${payment.stripeSessionId},
        from_stop_id = ${payment.fromStopId},
        to_stop_id = ${payment.toStopId},
        referral_code = COALESCE(referral_code, ${referralCode}),
        rider_key = COALESCE(rider_key, ${riderKey})
      WHERE id = ${payment.id}
    `;
    return;
  }
  await tx`
    INSERT INTO payments (
      id, label, subject, subject_id, trip_id, trip_date, amount_ron, fee_bani, headcount,
      status, paid_at, cancelled_at, stripe_session_id, from_stop_id, to_stop_id,
      referral_code, rider_key
    ) VALUES (
      ${payment.id}, ${payment.label}, ${payment.subject}, ${payment.subjectId},
      ${payment.tripId}, ${payment.date}, ${payment.amountRon}, ${payment.feeBani}, ${payment.headcount},
      ${payment.status}, ${payment.paidAt}, ${payment.cancelledAt}, ${payment.stripeSessionId},
      ${payment.fromStopId}, ${payment.toStopId}, ${referralCode}, ${riderKey}
    )
  `;
}

function cleanRiderKey(value: string | null | undefined): string | null {
  if (!value || !isRiderKey(value)) {
    return null;
  }
  return value;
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
    feeBani: row.fee_bani,
    headcount: row.headcount,
    status: row.status,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    stripeSessionId: row.stripe_session_id,
    fromStopId: row.from_stop_id,
    toStopId: row.to_stop_id,
  });
}

const STORED_STOP_ID = /^[a-z0-9-]{1,80}$/;

function paymentStops(
  fromStopId: string | null | undefined,
  toStopId: string | null | undefined,
): { fromStopId: string | null; toStopId: string | null } {
  const from = cleanPaymentStop(fromStopId);
  const to = cleanPaymentStop(toStopId);
  return { fromStopId: from, toStopId: to && to !== from ? to : null };
}

function cleanPaymentStop(value: string | null | undefined): string | null {
  if (value == null || value === "") {
    return null;
  }
  if (!STORED_STOP_ID.test(value)) {
    throw new Error("Payment is invalid.");
  }
  return value;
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

function isStoredFeeBani(value: number | null): boolean {
  return value === null || (Number.isInteger(value) && value >= 0 && value <= 20000);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

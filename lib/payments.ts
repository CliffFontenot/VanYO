import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import {
  CANCELLED_STATUS,
  PAID_STATUS,
  TEST_PAYMENT_LABEL,
  UNPAID_STATUS,
  isPaymentHeadcount,
  isStoredTestPayment,
  isStripeSessionId,
  paidHeadcountForTrip,
  parsePaymentRon,
  storedTestPayment,
  type PaymentSubject,
  type TestPayment,
} from "@/lib/test-payment";

const paymentsPath = path.join(process.cwd(), "data", "payments.json");

let writeQueue: Promise<void> = Promise.resolve();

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

export async function readPayments(): Promise<TestPayment[]> {
  await connection();
  return readPaymentsFromDisk();
}

export async function saveTestPayment(input: {
  subject: PaymentSubject;
  subjectId: string;
  tripId: string;
  date: string;
  amountRon: number;
  headcount: number;
  capacity: number;
}): Promise<SavePaymentResult> {
  assertPaymentInput(input);

  let result: SavePaymentResult | undefined;
  await enqueue(async () => {
    const payments = await readPaymentsFromDisk();
    const except = { subject: input.subject, subjectId: input.subjectId };
    const taken = paidHeadcountForTrip(payments, input.tripId, input.date, except);
    if (taken + input.headcount > input.capacity) {
      result = { ok: false, reason: "full" };
      return;
    }

    const index = payments.findIndex(
      (payment) => payment.subject === input.subject && payment.subjectId === input.subjectId,
    );
    const current = index >= 0 ? payments[index] : undefined;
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
    if (index >= 0) {
      payments[index] = payment;
    } else {
      payments.push(payment);
    }
    await writePayments(payments);
    result = { ok: true, payment };
  });

  if (!result) {
    throw new Error("Payment was not saved.");
  }
  return result;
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
}): Promise<UnpaidCheckoutResult> {
  assertPaymentInput(input);

  let result: UnpaidCheckoutResult | undefined;
  await enqueue(async () => {
    const payments = await readPaymentsFromDisk();
    const index = payments.findIndex(
      (payment) => payment.subject === input.subject && payment.subjectId === input.subjectId,
    );
    const current = index >= 0 ? payments[index] : undefined;
    if (current?.status === PAID_STATUS) {
      result = { ok: false, reason: "paid", payment: current };
      return;
    }

    const except = { subject: input.subject, subjectId: input.subjectId };
    const taken = paidHeadcountForTrip(payments, input.tripId, input.date, except);
    if (taken + input.headcount > input.capacity) {
      result = { ok: false, reason: "full" };
      return;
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
    if (index >= 0) {
      payments[index] = payment;
    } else {
      payments.push(payment);
    }
    await writePayments(payments);
    result = { ok: true, payment };
  });

  if (!result) {
    throw new Error("Payment was not saved.");
  }
  return result;
}

export async function attachStripeSession(
  paymentId: string,
  sessionId: string,
): Promise<TestPayment | null> {
  if (!isStripeSessionId(sessionId)) {
    return null;
  }

  let result: TestPayment | null | undefined;
  await enqueue(async () => {
    const payments = await readPaymentsFromDisk();
    const index = payments.findIndex((payment) => payment.id === paymentId);
    const current = index >= 0 ? payments[index] : undefined;
    if (!current || current.status !== UNPAID_STATUS) {
      result = null;
      return;
    }
    const payment: TestPayment = {
      ...current,
      label: TEST_PAYMENT_LABEL,
      stripeSessionId: sessionId,
    };
    if (!isStoredTestPayment(payment)) {
      throw new Error("Payment is invalid.");
    }
    payments[index] = payment;
    await writePayments(payments);
    result = payment;
  });

  if (result === undefined) {
    throw new Error("Payment was not updated.");
  }
  return result;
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

  let result: MarkStripeResult | undefined;
  await enqueue(async () => {
    const payments = await readPaymentsFromDisk();
    const index = payments.findIndex((payment) => payment.id === input.paymentId);
    const current = index >= 0 ? payments[index] : undefined;
    if (!current) {
      result = { ok: false, reason: "missing" };
      return;
    }
    if (current.stripeSessionId !== input.sessionId) {
      result = { ok: false, reason: "mismatch" };
      return;
    }
    // Already Achitat for this session: do not write again, so the seat drops once.
    if (current.status === PAID_STATUS) {
      result = { ok: true, payment: current, already: true };
      return;
    }
    if (current.status === CANCELLED_STATUS) {
      result = { ok: false, reason: "cancelled" };
      return;
    }
    if (current.amountRon !== input.amountRon || current.headcount !== input.headcount) {
      result = { ok: false, reason: "mismatch" };
      return;
    }

    const taken = paidHeadcountForTrip(payments, current.tripId, current.date, {
      subject: current.subject,
      subjectId: current.subjectId,
    });
    if (taken + current.headcount > input.capacity) {
      result = { ok: false, reason: "full" };
      return;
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
    payments[index] = payment;
    await writePayments(payments);
    result = { ok: true, payment, already: false };
  });

  if (!result) {
    throw new Error("Payment was not updated.");
  }
  return result;
}

export async function cancelTestPaymentRecord(
  paymentId: string,
  tripId: string,
  date: string,
): Promise<{ ok: true; payment: TestPayment } | { ok: false; reason: "missing" | "already" }> {
  let result: { ok: true; payment: TestPayment } | { ok: false; reason: "missing" | "already" } | undefined;
  await enqueue(async () => {
    const payments = await readPaymentsFromDisk();
    const index = payments.findIndex((payment) => payment.id === paymentId);
    const current = index >= 0 ? payments[index] : undefined;
    if (!current || current.tripId !== tripId || current.date !== date) {
      result = { ok: false, reason: "missing" };
      return;
    }
    if (current.status === CANCELLED_STATUS) {
      result = { ok: false, reason: "already" };
      return;
    }
    if (current.status !== PAID_STATUS) {
      result = { ok: false, reason: "missing" };
      return;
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
    payments[index] = payment;
    await writePayments(payments);
    result = { ok: true, payment };
  });

  if (!result) {
    throw new Error("Payment was not updated.");
  }
  return result;
}

async function readPaymentsFromDisk(): Promise<TestPayment[]> {
  try {
    const raw = await readFile(paymentsPath, "utf8");
    return parsePayments(raw);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return [];
    }
    throw error;
  }
}

async function writePayments(payments: TestPayment[]): Promise<void> {
  const body = `${JSON.stringify({ label: TEST_PAYMENT_LABEL, payments }, null, 2)}\n`;
  const temporaryPath = `${paymentsPath}.tmp`;
  await writeFile(temporaryPath, body, "utf8");
  await rename(temporaryPath, paymentsPath);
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

function enqueue(task: () => Promise<void>): Promise<void> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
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

function isErrno(error: unknown, code: string): boolean {
  return isRecord(error) && error.code === code;
}

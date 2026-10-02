import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import {
  CANCELLED_STATUS,
  PAID_STATUS,
  TEST_PAYMENT_LABEL,
  isPaymentHeadcount,
  isStoredTestPayment,
  paidHeadcountForTrip,
  parsePaymentRon,
  type PaymentSubject,
  type TestPayment,
} from "@/lib/test-payment";

const paymentsPath = path.join(process.cwd(), "data", "payments.json");

let writeQueue: Promise<void> = Promise.resolve();

export type SavePaymentResult =
  | { ok: true; payment: TestPayment }
  | { ok: false; reason: "full" };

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
  if (
    !isPaymentHeadcount(input.subject, input.headcount) ||
    parsePaymentRon(String(input.amountRon)) !== input.amountRon ||
    !Number.isInteger(input.capacity) ||
    input.capacity < 0
  ) {
    throw new Error("Payment is invalid.");
  }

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
    if (!isStoredTestPayment(item)) {
      continue;
    }
    bySubject.set(`${item.subject}:${item.subjectId}`, item);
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrno(error: unknown, code: string): boolean {
  return isRecord(error) && error.code === code;
}

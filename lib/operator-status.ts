import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { isIsoDate } from "@/lib/format";
import {
  isOperatorStatusCode,
  type OperatorStatusCode,
  type OperatorStatusRecord,
} from "@/lib/trip-status";

const statusPath = path.join(process.cwd(), "data", "operator-status.json");

let writeQueue: Promise<void> = Promise.resolve();

export async function readOperatorStatuses(): Promise<OperatorStatusRecord[]> {
  await connection();
  return readStatusesFromDisk();
}

export async function saveOperatorStatus(input: {
  tripId: string;
  date: string;
  code: OperatorStatusCode;
}): Promise<OperatorStatusRecord> {
  const record: OperatorStatusRecord = {
    tripId: input.tripId,
    date: input.date,
    code: input.code,
    source: "operator",
    updatedAt: new Date().toISOString(),
  };

  await enqueue(async () => {
    const statuses = await readStatusesFromDisk();
    statuses.push(record);
    const body = `${JSON.stringify({ source: "operator", statuses }, null, 2)}\n`;
    const temporaryPath = `${statusPath}.tmp`;
    await writeFile(temporaryPath, body, "utf8");
    await rename(temporaryPath, statusPath);
  });

  return record;
}

async function readStatusesFromDisk(): Promise<OperatorStatusRecord[]> {
  try {
    const raw = await readFile(statusPath, "utf8");
    return parseStatuses(raw);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return [];
    }
    throw error;
  }
}

function parseStatuses(raw: string): OperatorStatusRecord[] {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.statuses)) {
    throw new Error("Operator status file must contain a statuses array.");
  }
  return parsed.statuses.flatMap((item) => {
    const status = parseStatus(item);
    return status ? [status] : [];
  });
}

function parseStatus(value: unknown): OperatorStatusRecord | null {
  if (!isRecord(value)) {
    return null;
  }
  const { tripId, date, code, source, updatedAt } = value;
  if (typeof tripId !== "string" || !/^(sample|operator)-[a-z0-9-]+$/.test(tripId)) {
    return null;
  }
  if (typeof date !== "string" || !isIsoDate(date)) {
    return null;
  }
  if (typeof code !== "string" || !isOperatorStatusCode(code)) {
    return null;
  }
  if (source !== "operator") {
    return null;
  }
  if (typeof updatedAt !== "string" || updatedAt.length === 0) {
    return null;
  }
  return { tripId, date, code, source: "operator", updatedAt };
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

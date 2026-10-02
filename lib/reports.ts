import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { isIsoDate } from "@/lib/format";
import {
  isDelayChoice,
  type DelayChoice,
  type RiderReport,
} from "@/lib/trip-status";

const reportsPath = path.join(process.cwd(), "data", "reports.json");

let writeQueue: Promise<void> = Promise.resolve();

export async function readRiderReports(): Promise<RiderReport[]> {
  await connection();
  return readReportsFromDisk();
}

export async function addRiderReport(input: {
  tripId: string;
  date: string;
  choice: DelayChoice;
}): Promise<RiderReport> {
  const report: RiderReport = {
    id: `rider-${crypto.randomUUID()}`,
    tripId: input.tripId,
    date: input.date,
    choice: input.choice,
    source: "rider",
    reportedAt: new Date().toISOString(),
  };

  await enqueue(async () => {
    const reports = await readReportsFromDisk();
    reports.push(report);
    const body = `${JSON.stringify({ source: "rider", reports }, null, 2)}\n`;
    const temporaryPath = `${reportsPath}.tmp`;
    await writeFile(temporaryPath, body, "utf8");
    await rename(temporaryPath, reportsPath);
  });

  return report;
}

async function readReportsFromDisk(): Promise<RiderReport[]> {
  try {
    const raw = await readFile(reportsPath, "utf8");
    return parseReports(raw);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return [];
    }
    throw error;
  }
}

function parseReports(raw: string): RiderReport[] {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.reports)) {
    throw new Error("Rider reports file must contain a reports array.");
  }
  return parsed.reports.flatMap((item) => {
    const report = parseReport(item);
    return report ? [report] : [];
  });
}

function parseReport(value: unknown): RiderReport | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, tripId, date, choice, source, reportedAt } = value;
  if (typeof id !== "string" || id.length === 0) {
    return null;
  }
  if (typeof tripId !== "string" || !/^(sample|operator)-[a-z0-9-]+$/.test(tripId)) {
    return null;
  }
  if (typeof date !== "string" || !isIsoDate(date)) {
    return null;
  }
  if (typeof choice !== "string" || !isDelayChoice(choice)) {
    return null;
  }
  if (source !== "rider") {
    return null;
  }
  if (typeof reportedAt !== "string" || reportedAt.length === 0) {
    return null;
  }
  return { id, tripId, date, choice, source: "rider", reportedAt };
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

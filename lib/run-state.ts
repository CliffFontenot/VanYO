import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { isIsoDate } from "@/lib/format";
import { isRunCode, type RunCode, type RunState } from "@/lib/run";

const runPath = path.join(process.cwd(), "data", "run-state.json");
const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;

let writeQueue: Promise<void> = Promise.resolve();

export async function readRunStates(): Promise<RunState[]> {
  await connection();
  return readRunsFromDisk();
}

export async function saveRunState(input: {
  tripId: string;
  date: string;
  code: RunCode;
}): Promise<{ state: RunState; changed: boolean }> {
  const record: RunState = {
    tripId: input.tripId,
    date: input.date,
    code: input.code,
    source: "operator",
    updatedAt: new Date().toISOString(),
  };
  let state = record;
  let changed = false;

  await enqueue(async () => {
    const runs = await readRunsFromDisk();
    const current = latestRun(record.tripId, record.date, runs);
    if (current?.code === record.code) {
      state = current;
      changed = false;
      return;
    }
    runs.push(record);
    state = record;
    changed = true;
    const body = `${JSON.stringify({ source: "operator", runs }, null, 2)}\n`;
    const temporaryPath = `${runPath}.tmp`;
    await writeFile(temporaryPath, body, "utf8");
    await rename(temporaryPath, runPath);
  });

  return { state, changed };
}

export function runForTrip(
  tripId: string,
  date: string,
  runs: readonly RunState[],
): RunCode | null {
  return latestRun(tripId, date, runs)?.code ?? null;
}

function latestRun(
  tripId: string,
  date: string,
  runs: readonly RunState[],
): RunState | null {
  let latest: RunState | null = null;
  for (const run of runs) {
    if (run.tripId !== tripId || run.date !== date) {
      continue;
    }
    if (!latest || run.updatedAt >= latest.updatedAt) {
      latest = run;
    }
  }
  return latest;
}

async function readRunsFromDisk(): Promise<RunState[]> {
  try {
    const raw = await readFile(runPath, "utf8");
    return parseRuns(raw);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return [];
    }
    throw error;
  }
}

function parseRuns(raw: string): RunState[] {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.runs)) {
    throw new Error("Run state file must contain a runs array.");
  }
  return parsed.runs.flatMap((item) => {
    const run = parseRun(item);
    return run ? [run] : [];
  });
}

function parseRun(value: unknown): RunState | null {
  if (!isRecord(value)) {
    return null;
  }
  const { tripId, date, code, source, updatedAt } = value;
  if (typeof tripId !== "string" || !TRIP_ID_PATTERN.test(tripId)) {
    return null;
  }
  if (typeof date !== "string" || !isIsoDate(date)) {
    return null;
  }
  if (typeof code !== "string" || !isRunCode(code)) {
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

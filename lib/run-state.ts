import { connection } from "next/server";
import { query, transaction, type Tx } from "@/lib/db";
import { isIsoDate } from "@/lib/format";
import { isRunCode, type RunCode, type RunState } from "@/lib/run";

const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;

type RunRow = {
  trip_id: string;
  trip_date: string;
  code: string;
  source: string;
  updated_at: string;
};

export async function readRunStates(): Promise<RunState[]> {
  await connection();
  return readRuns();
}

export function runStatesFromJson(raw: string): RunState[] {
  return parseRuns(raw);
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

  return transaction(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${record.tripId}), hashtext(${`run:${record.date}`}))`;
    const runs = await readRunsForTrip(tx, record.tripId, record.date);
    const current = latestRun(record.tripId, record.date, runs);
    if (current?.code === record.code) {
      return { state: current, changed: false };
    }
    await tx`
      INSERT INTO run_states (id, trip_id, trip_date, code, source, updated_at)
      VALUES (
        ${`run-${crypto.randomUUID()}`}, ${record.tripId}, ${record.date},
        ${record.code}, ${record.source}, ${record.updatedAt}
      )
    `;
    return { state: record, changed: true };
  });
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

async function readRuns(): Promise<RunState[]> {
  const rows = await query(
    (sql) => sql<RunRow[]>`
      SELECT trip_id, trip_date, code, source, updated_at
      FROM run_states
      ORDER BY seq ASC
    `,
  );
  return rows.flatMap((row) => {
    const run = parseRun(rowToValue(row));
    return run ? [run] : [];
  });
}

async function readRunsForTrip(tx: Tx, tripId: string, date: string): Promise<RunState[]> {
  const rows = await tx<RunRow[]>`
    SELECT trip_id, trip_date, code, source, updated_at
    FROM run_states
    WHERE trip_id = ${tripId} AND trip_date = ${date}
    ORDER BY seq ASC
  `;
  return rows.flatMap((row) => {
    const run = parseRun(rowToValue(row));
    return run ? [run] : [];
  });
}

function rowToValue(row: RunRow): unknown {
  return {
    tripId: row.trip_id,
    date: row.trip_date,
    code: row.code,
    source: row.source,
    updatedAt: row.updated_at,
  };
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

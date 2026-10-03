import { connection } from "next/server";
import { query } from "@/lib/db";
import { isIsoDate } from "@/lib/format";
import {
  isOperatorStatusCode,
  type OperatorStatusCode,
  type OperatorStatusRecord,
} from "@/lib/trip-status";

type StatusRow = {
  trip_id: string;
  trip_date: string;
  code: string;
  source: string;
  updated_at: string;
};

export async function readOperatorStatuses(): Promise<OperatorStatusRecord[]> {
  await connection();
  const rows = await query(
    (sql) => sql<StatusRow[]>`
      SELECT trip_id, trip_date, code, source, updated_at
      FROM operator_statuses
      ORDER BY seq ASC
    `,
  );
  return rows.flatMap((row) => {
    const status = parseStatus({
      tripId: row.trip_id,
      date: row.trip_date,
      code: row.code,
      source: row.source,
      updatedAt: row.updated_at,
    });
    return status ? [status] : [];
  });
}

export function operatorStatusesFromJson(raw: string): OperatorStatusRecord[] {
  return parseStatuses(raw);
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

  await query(
    (sql) => sql`
      INSERT INTO operator_statuses (id, trip_id, trip_date, code, source, updated_at)
      VALUES (
        ${`status-${crypto.randomUUID()}`}, ${record.tripId}, ${record.date},
        ${record.code}, ${record.source}, ${record.updatedAt}
      )
    `,
  );

  return record;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

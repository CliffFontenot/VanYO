import { connection } from "next/server";
import { query } from "@/lib/db";
import { isIsoDate } from "@/lib/format";
import {
  isDelayChoice,
  type DelayChoice,
  type RiderReport,
} from "@/lib/trip-status";

type ReportRow = {
  id: string;
  trip_id: string;
  trip_date: string;
  choice: string;
  source: string;
  reported_at: string;
};

export async function readRiderReports(): Promise<RiderReport[]> {
  await connection();
  const rows = await query(
    (sql) => sql<ReportRow[]>`
      SELECT id, trip_id, trip_date, choice, source, reported_at
      FROM delay_reports
      ORDER BY seq ASC
    `,
  );
  return rows.flatMap((row) => {
    const report = parseReport({
      id: row.id,
      tripId: row.trip_id,
      date: row.trip_date,
      choice: row.choice,
      source: row.source,
      reportedAt: row.reported_at,
    });
    return report ? [report] : [];
  });
}

export function delayReportsFromJson(raw: string): RiderReport[] {
  return parseReports(raw);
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

  await query(
    (sql) => sql`
      INSERT INTO delay_reports (id, trip_id, trip_date, choice, source, reported_at)
      VALUES (
        ${report.id}, ${report.tripId}, ${report.date}, ${report.choice},
        ${report.source}, ${report.reportedAt}
      )
    `,
  );

  return report;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

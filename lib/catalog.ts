import { query } from "@/lib/db";
import { todayInBucharest } from "@/lib/format";
import {
  SAMPLE_LABEL,
  SAMPLE_WINDOW_DAYS,
  isStopId,
  materializeSampleTrip,
  type StopId,
  type Trip,
} from "@/lib/catalog-shared";

export {
  OPERATOR_LABEL,
  SAMPLE_LABEL,
  SAMPLE_WINDOW_DAYS,
  STOPS,
  isRealisticDuration,
  isStopId,
  knownStop,
  materializeSampleTrip,
  parseCatalog,
  resolveStopId,
  stopName,
  type Operator,
  type ParsedCatalog,
  type Stop,
  type StopId,
  type StoredSampleTrip,
  type Trip,
  type TripLabel,
} from "@/lib/catalog-shared";

type SampleRow = {
  id: string;
  day_offset: number | null;
  from_stop_id: string;
  to_stop_id: string;
  departs_at: string;
  arrives_at: string;
  price_ron: number;
  operator_id: string | null;
  seats_left: number;
  operator_name: string | null;
};

export async function listSampleTrips(today = todayInBucharest()): Promise<Trip[]> {
  const rows = await readSampleRows();
  return rows.map((row) => tripFromRow(row, today)).sort(compareTrips);
}

export async function searchTrips(
  from: StopId,
  to: StopId,
  date: string,
  today = todayInBucharest(),
): Promise<Trip[]> {
  const rows = await readSampleRows();
  return rows
    .map((row) => tripFromRow(row, today))
    .filter((trip) => trip.fromStopId === from && trip.toStopId === to && trip.date === date)
    .sort(compareTrips);
}

export async function getTrip(id: string, today = todayInBucharest()): Promise<Trip | undefined> {
  const rows = await query(
    (sql) => sql<SampleRow[]>`
      SELECT
        t.id,
        t.day_offset,
        t.from_stop_id,
        t.to_stop_id,
        t.departs_at,
        t.arrives_at,
        t.price_ron,
        t.operator_id,
        t.seats_left,
        o.name AS operator_name
      FROM trips t
      LEFT JOIN operators o ON o.id = t.operator_id
      WHERE t.label = ${SAMPLE_LABEL} AND t.id = ${id}
    `,
  );
  const row = rows[0];
  return row ? tripFromRow(row, today) : undefined;
}

async function readSampleRows(): Promise<SampleRow[]> {
  return query(
    (sql) => sql<SampleRow[]>`
      SELECT
        t.id,
        t.day_offset,
        t.from_stop_id,
        t.to_stop_id,
        t.departs_at,
        t.arrives_at,
        t.price_ron,
        t.operator_id,
        t.seats_left,
        o.name AS operator_name
      FROM trips t
      LEFT JOIN operators o ON o.id = t.operator_id
      WHERE t.label = ${SAMPLE_LABEL}
    `,
  );
}

function tripFromRow(row: SampleRow, today: string): Trip {
  if (
    typeof row.day_offset !== "number" ||
    !Number.isInteger(row.day_offset) ||
    row.day_offset < 0 ||
    row.day_offset >= SAMPLE_WINDOW_DAYS
  ) {
    throw new Error(`Sample catalog: Trip ${row.id} must fall in the next ${SAMPLE_WINDOW_DAYS} days.`);
  }
  if (!isStopId(row.from_stop_id) || !isStopId(row.to_stop_id)) {
    throw new Error(`Sample catalog: Trip ${row.id} has an unknown stop.`);
  }
  if (!row.operator_id || !row.operator_name) {
    throw new Error(`Sample catalog: Trip ${row.id} has an unknown operator.`);
  }
  return materializeSampleTrip(
    {
      id: row.id,
      label: SAMPLE_LABEL,
      dayOffset: row.day_offset,
      fromStopId: row.from_stop_id,
      toStopId: row.to_stop_id,
      departsAt: row.departs_at,
      arrivesAt: row.arrives_at,
      priceRon: row.price_ron,
      operatorId: row.operator_id,
      seatsLeft: row.seats_left,
    },
    row.operator_name,
    today,
  );
}

function compareTrips(left: Trip, right: Trip): number {
  const byDate = left.date.localeCompare(right.date);
  if (byDate !== 0) {
    return byDate;
  }
  return left.departsAt.localeCompare(right.departsAt);
}

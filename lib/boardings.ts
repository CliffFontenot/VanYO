import { connection } from "next/server";
import { query } from "@/lib/db";
import { isIsoDate } from "@/lib/format";
import { isRiderKey } from "@/lib/rider-key";
import { storedReferralCode } from "@/lib/referral";
import { shownStops } from "@/lib/route-stops";
import type { StopId } from "@/lib/trips";

const STORED_STOP_ID = /^[a-z0-9-]{1,80}$/;

const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;
const NAME_LIMIT = 60;

export type Boarding = {
  id: string;
  tripId: string;
  date: string;
  name: string;
  stopId: string;
  /** Null means the rider stays on until the end of the trip. */
  toStopId: string | null;
  source: "rider";
  reportedAt: string;
};

export type WaitingRider = {
  id: string;
  name: string;
};

export type WaitingStop = {
  stopId: string;
  stopName: string;
  count: number;
  names: string[];
  riders: WaitingRider[];
};

type BoardingRow = {
  id: string;
  trip_id: string;
  trip_date: string;
  name: string;
  stop_id: string;
  to_stop_id: string | null;
  source: string;
  reported_at: string;
};

export async function readBoardings(): Promise<Boarding[]> {
  await connection();
  const rows = await query(
    (sql) => sql<BoardingRow[]>`
      SELECT id, trip_id, trip_date, name, stop_id, to_stop_id, source, reported_at
      FROM boardings
      ORDER BY reported_at, id
    `,
  );
  return rows.flatMap((row) => {
    const boarding = parseBoarding(rowToValue(row));
    return boarding ? [boarding] : [];
  });
}

export function boardingsFromJson(raw: string): Boarding[] {
  return parseBoardings(raw);
}

export function boardingNameKey(name: string): string {
  return name.toLocaleLowerCase("ro-RO");
}

export async function saveBoarding(input: {
  tripId: string;
  date: string;
  name: string;
  stopId: string;
  toStopId: string | null;
  referralCode?: string | null;
  riderKey?: string | null;
}): Promise<Boarding> {
  const name = cleanName(input.name);
  const toStopId = input.toStopId && input.toStopId !== input.stopId ? input.toStopId : null;
  if (
    !name ||
    !TRIP_ID_PATTERN.test(input.tripId) ||
    !isIsoDate(input.date) ||
    !STORED_STOP_ID.test(input.stopId) ||
    (toStopId !== null && !STORED_STOP_ID.test(toStopId))
  ) {
    throw new Error("Boarding is invalid.");
  }

  const key = boardingNameKey(name);
  const referralCode = await storedReferralCode(input.referralCode);
  const riderKey = input.riderKey && isRiderKey(input.riderKey) ? input.riderKey : null;
  const rows = await query(
    (sql) => sql<BoardingRow[]>`
      INSERT INTO boardings (
        id, trip_id, trip_date, name, name_key, stop_id, to_stop_id, source, reported_at,
        referral_code, rider_key
      ) VALUES (
        ${`board-${crypto.randomUUID()}`}, ${input.tripId}, ${input.date}, ${name},
        ${key}, ${input.stopId}, ${toStopId}, ${"rider"}, ${new Date().toISOString()},
        ${referralCode}, ${riderKey}
      )
      ON CONFLICT (trip_id, trip_date, name_key)
      DO UPDATE SET
        name = EXCLUDED.name,
        stop_id = EXCLUDED.stop_id,
        to_stop_id = EXCLUDED.to_stop_id,
        referral_code = COALESCE(boardings.referral_code, EXCLUDED.referral_code),
        rider_key = COALESCE(boardings.rider_key, EXCLUDED.rider_key)
      RETURNING id, trip_id, trip_date, name, stop_id, to_stop_id, source, reported_at
    `,
  );
  const saved = rows[0] ? parseBoarding(rowToValue(rows[0])) : null;
  if (!saved) {
    throw new Error("Boarding was not saved.");
  }
  return saved;
}

export function waitingForTrip(
  trip: {
    id: string;
    date: string;
    fromStopId: StopId;
    toStopId: StopId;
    itinerary?: { id: string; name: string }[] | null;
  },
  boardings: readonly Boarding[],
): WaitingStop[] {
  const mine = boardings
    .filter((boarding) => boarding.tripId === trip.id && boarding.date === trip.date)
    .slice()
    .sort((left, right) => left.reportedAt.localeCompare(right.reportedAt));

  return shownStops(trip)
    .slice(0, -1)
    .map((stop) => {
    const people = mine.filter((boarding) => boarding.stopId === stop.id);
    return {
      stopId: stop.id,
      stopName: stop.name,
      count: people.length,
      names: people.map((person) => person.name),
      riders: people.map((person) => ({ id: person.id, name: person.name })),
    };
  });
}

/**
 * Itinerary stops, plus boardings whose stop was taken off the route.
 * The boarding keeps its stop id, and the drive page still lists those riders.
 */
export async function keptWaitingForTrip(
  trip: {
    id: string;
    date: string;
    fromStopId: StopId;
    toStopId: StopId;
    itinerary?: { id: string; name: string }[] | null;
  },
  boardings: readonly Boarding[],
): Promise<WaitingStop[]> {
  const listed = waitingForTrip(trip, boardings);
  const known = new Set(shownStops(trip).map((stop) => stop.id));
  const extraIds = [
    ...new Set(
      boardings
        .filter((boarding) => boarding.tripId === trip.id && boarding.date === trip.date && !known.has(boarding.stopId))
        .map((boarding) => boarding.stopId),
    ),
  ];
  if (extraIds.length === 0) {
    return listed;
  }
  const names = await query(
    (sql) => sql<{ id: string; name: string }[]>`
      SELECT id, name FROM stops WHERE id IN ${sql(extraIds)}
    `,
  );
  const nameById = new Map(names.map((row) => [row.id, row.name]));
  const mine = boardings.filter((boarding) => boarding.tripId === trip.id && boarding.date === trip.date);
  const extras: WaitingStop[] = extraIds.map((stopId) => {
    const people = mine.filter((boarding) => boarding.stopId === stopId);
    return {
      stopId,
      stopName: nameById.get(stopId) ?? "Oprire",
      count: people.length,
      names: people.map((person) => person.name),
      riders: people.map((person) => ({ id: person.id, name: person.name })),
    };
  });
  return [...listed, ...extras];
}

export function boardingForName(
  boardings: readonly Boarding[],
  tripId: string,
  date: string,
  name: string,
): Boarding | undefined {
  const cleaned = cleanName(name);
  if (!cleaned) {
    return undefined;
  }
  const key = boardingNameKey(cleaned);
  return boardings.find(
    (boarding) =>
      boarding.tripId === tripId && boarding.date === date && boardingNameKey(boarding.name) === key,
  );
}

function cleanName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > NAME_LIMIT) {
    return null;
  }
  return name;
}

function rowToValue(row: BoardingRow): unknown {
  return {
    id: row.id,
    tripId: row.trip_id,
    date: row.trip_date,
    name: row.name,
    stopId: row.stop_id,
    toStopId: row.to_stop_id,
    source: row.source,
    reportedAt: row.reported_at,
  };
}

function parseBoardings(raw: string): Boarding[] {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.boardings)) {
    throw new Error("Boardings file must contain a boardings array.");
  }
  return parsed.boardings.flatMap((item) => {
    const boarding = parseBoarding(item);
    return boarding ? [boarding] : [];
  });
}

function parseBoarding(value: unknown): Boarding | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, tripId, date, name, stopId, source, reportedAt } = value;
  const toStopId = value.toStopId === undefined || value.toStopId === null ? null : value.toStopId;
  if (typeof id !== "string" || id.length === 0) {
    return null;
  }
  if (typeof tripId !== "string" || !TRIP_ID_PATTERN.test(tripId)) {
    return null;
  }
  if (typeof date !== "string" || !isIsoDate(date)) {
    return null;
  }
  if (typeof name !== "string" || !cleanName(name) || name !== cleanName(name)) {
    return null;
  }
  if (typeof stopId !== "string" || !STORED_STOP_ID.test(stopId)) {
    return null;
  }
  if (toStopId !== null && (typeof toStopId !== "string" || !STORED_STOP_ID.test(toStopId))) {
    return null;
  }
  if (source !== "rider") {
    return null;
  }
  if (typeof reportedAt !== "string" || reportedAt.length === 0) {
    return null;
  }
  return { id, tripId, date, name, stopId, toStopId, source: "rider", reportedAt };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

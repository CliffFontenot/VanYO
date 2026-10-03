import { connection } from "next/server";
import { query } from "@/lib/db";
import {
  isGpsRecordedAt,
  isLatitude,
  isLongitude,
  roundCoordinate,
  type PhonePosition,
} from "@/lib/phone-position";

const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;

type PositionRow = {
  trip_id: string;
  latitude: number;
  longitude: number;
  recorded_at: string;
};

export async function readPositions(): Promise<PhonePosition[]> {
  await connection();
  const rows = await query(
    (sql) => sql<PositionRow[]>`
      SELECT trip_id, latitude, longitude, recorded_at
      FROM positions
      ORDER BY recorded_at, trip_id
    `,
  );
  return rows.flatMap((row) => {
    const position = parsePosition({
      tripId: row.trip_id,
      latitude: row.latitude,
      longitude: row.longitude,
      recordedAt: row.recorded_at,
    });
    return position ? [position] : [];
  });
}

export function positionsFromJson(raw: string): PhonePosition[] {
  return parsePositions(raw);
}

export async function savePhonePosition(input: {
  tripId: string;
  latitude: number;
  longitude: number;
  recordedAt?: string;
}): Promise<PhonePosition> {
  if (input.recordedAt !== undefined && !isGpsRecordedAt(input.recordedAt)) {
    throw new Error("GPS recordedAt is not valid.");
  }
  const record: PhonePosition = {
    tripId: input.tripId,
    latitude: roundCoordinate(input.latitude),
    longitude: roundCoordinate(input.longitude),
    recordedAt: input.recordedAt ?? new Date().toISOString(),
  };

  await query(
    (sql) => sql`
      INSERT INTO positions (trip_id, latitude, longitude, recorded_at)
      VALUES (${record.tripId}, ${record.latitude}, ${record.longitude}, ${record.recordedAt})
      ON CONFLICT (trip_id) DO UPDATE SET
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        recorded_at = EXCLUDED.recorded_at
    `,
  );

  return record;
}

export function positionForTrip(
  tripId: string,
  positions: readonly PhonePosition[],
): PhonePosition | null {
  for (let index = positions.length - 1; index >= 0; index -= 1) {
    const position = positions[index];
    if (position?.tripId === tripId) {
      return position;
    }
  }
  return null;
}

function parsePositions(raw: string): PhonePosition[] {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.positions)) {
    throw new Error("Positions file must contain a positions array.");
  }
  return parsed.positions.flatMap((item) => {
    const position = parsePosition(item);
    return position ? [position] : [];
  });
}

function parsePosition(value: unknown): PhonePosition | null {
  if (!isRecord(value)) {
    return null;
  }
  const { tripId, latitude, longitude, recordedAt } = value;
  if (typeof tripId !== "string" || !TRIP_ID_PATTERN.test(tripId)) {
    return null;
  }
  if (!isLatitude(latitude) || !isLongitude(longitude)) {
    return null;
  }
  if (typeof recordedAt !== "string" || !Number.isFinite(Date.parse(recordedAt))) {
    return null;
  }
  return {
    tripId,
    latitude: roundCoordinate(latitude),
    longitude: roundCoordinate(longitude),
    recordedAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

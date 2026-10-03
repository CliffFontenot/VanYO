import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import {
  isGpsRecordedAt,
  isLatitude,
  isLongitude,
  roundCoordinate,
  type PhonePosition,
} from "@/lib/phone-position";

const positionsPath = path.join(process.cwd(), "data", "positions.json");
const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;

let writeQueue: Promise<void> = Promise.resolve();

export async function readPositions(): Promise<PhonePosition[]> {
  await connection();
  return readPositionsFromDisk();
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

  await enqueue(async () => {
    const positions = await readPositionsFromDisk();
    const index = positions.findIndex((position) => position.tripId === record.tripId);
    if (index === -1) {
      positions.push(record);
    } else {
      positions[index] = record;
    }
    const body = `${JSON.stringify({ positions }, null, 2)}\n`;
    const temporaryPath = `${positionsPath}.tmp`;
    await writeFile(temporaryPath, body, "utf8");
    await rename(temporaryPath, positionsPath);
  });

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

async function readPositionsFromDisk(): Promise<PhonePosition[]> {
  try {
    const raw = await readFile(positionsPath, "utf8");
    return parsePositions(raw);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return [];
    }
    throw error;
  }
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

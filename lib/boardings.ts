import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { isIsoDate } from "@/lib/format";
import { boardingStops } from "@/lib/route-stops";
import { isStopId, type StopId } from "@/lib/trips";

const boardingsPath = path.join(process.cwd(), "data", "boardings.json");
const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;
const NAME_LIMIT = 60;

let writeQueue: Promise<void> = Promise.resolve();

export type Boarding = {
  id: string;
  tripId: string;
  date: string;
  name: string;
  stopId: StopId;
  source: "rider";
  reportedAt: string;
};

export type WaitingRider = {
  id: string;
  name: string;
};

export type WaitingStop = {
  stopId: StopId;
  stopName: string;
  count: number;
  names: string[];
  riders: WaitingRider[];
};

export async function readBoardings(): Promise<Boarding[]> {
  await connection();
  return readBoardingsFromDisk();
}

export async function saveBoarding(input: {
  tripId: string;
  date: string;
  name: string;
  stopId: StopId;
}): Promise<Boarding> {
  const name = cleanName(input.name);
  if (!name || !TRIP_ID_PATTERN.test(input.tripId) || !isIsoDate(input.date)) {
    throw new Error("Boarding is invalid.");
  }

  let saved: Boarding | undefined;
  await enqueue(async () => {
    const boardings = await readBoardingsFromDisk();
    const key = nameKey(name);
    const index = boardings.findIndex(
      (boarding) =>
        boarding.tripId === input.tripId &&
        boarding.date === input.date &&
        nameKey(boarding.name) === key,
    );
    if (index >= 0) {
      const current = boardings[index];
      saved = { ...current, name, stopId: input.stopId };
      boardings[index] = saved;
    } else {
      saved = {
        id: `board-${crypto.randomUUID()}`,
        tripId: input.tripId,
        date: input.date,
        name,
        stopId: input.stopId,
        source: "rider",
        reportedAt: new Date().toISOString(),
      };
      boardings.push(saved);
    }
    const body = `${JSON.stringify({ source: "rider", boardings }, null, 2)}\n`;
    const temporaryPath = `${boardingsPath}.tmp`;
    await writeFile(temporaryPath, body, "utf8");
    await rename(temporaryPath, boardingsPath);
  });

  if (!saved) {
    throw new Error("Boarding was not saved.");
  }
  return saved;
}

export function waitingForTrip(
  trip: { id: string; date: string; fromStopId: StopId; toStopId: StopId },
  boardings: readonly Boarding[],
): WaitingStop[] {
  const mine = boardings
    .filter((boarding) => boarding.tripId === trip.id && boarding.date === trip.date)
    .slice()
    .sort((left, right) => left.reportedAt.localeCompare(right.reportedAt));

  return boardingStops(trip.fromStopId, trip.toStopId).map((stop) => {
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
  const key = nameKey(cleaned);
  return boardings.find(
    (boarding) =>
      boarding.tripId === tripId && boarding.date === date && nameKey(boarding.name) === key,
  );
}

function cleanName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > NAME_LIMIT) {
    return null;
  }
  return name;
}

function nameKey(name: string): string {
  return name.toLocaleLowerCase("ro-RO");
}

async function readBoardingsFromDisk(): Promise<Boarding[]> {
  try {
    const raw = await readFile(boardingsPath, "utf8");
    return parseBoardings(raw);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return [];
    }
    throw error;
  }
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
  if (typeof stopId !== "string" || !isStopId(stopId)) {
    return null;
  }
  if (source !== "rider") {
    return null;
  }
  if (typeof reportedAt !== "string" || reportedAt.length === 0) {
    return null;
  }
  return { id, tripId, date, name, stopId, source: "rider", reportedAt };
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

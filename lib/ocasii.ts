import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import {
  cleanOcasieName,
  cleanOcasieNote,
  corridorFallbackPin,
  isNearCorridor,
  isOcasieId,
  isOcasiePinSource,
  isOcasieStatus,
  isStoredCoordinate,
  parseHeadcount,
  roundStoredPin,
  type Ocasie,
  type OcasiePinSource,
} from "@/lib/ocazie";

const ocasiiPath = path.join(process.cwd(), "data", "ocasii.json");
const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;

let writeQueue: Promise<void> = Promise.resolve();

export type NewOcasie = {
  name: string;
  headcount: number;
  note: string;
  latitude: number;
  longitude: number;
  pinSource: OcasiePinSource;
};

export async function readOcasii(): Promise<Ocasie[]> {
  await connection();
  return readOcasiiFromDisk();
}

export async function readOcasie(id: string): Promise<Ocasie | null> {
  await connection();
  if (!isOcasieId(id)) {
    return null;
  }
  const requests = await readOcasiiFromDisk();
  return requests.find((request) => request.id === id) ?? null;
}

export async function saveOcasie(input: NewOcasie): Promise<Ocasie> {
  const name = cleanOcasieName(input.name);
  const note = cleanOcasieNote(input.note);
  const headcount = parseHeadcount(String(input.headcount));
  if (!name || !note || headcount === null || !isOcasiePinSource(input.pinSource)) {
    throw new Error("Ocasie is invalid.");
  }
  const pin =
    input.pinSource === "corridor"
      ? corridorFallbackPin()
      : roundStoredPin(input.latitude, input.longitude);
  if (!pin || !isStoredCoordinate(pin.latitude, pin.longitude)) {
    throw new Error("Ocasie pin is invalid.");
  }

  const saved: Ocasie = {
    id: `ocazie-${crypto.randomUUID()}`,
    name,
    headcount,
    note,
    latitude: pin.latitude,
    longitude: pin.longitude,
    pinSource: input.pinSource,
    status: "open",
    acceptedTripId: null,
    ignoredTripIds: [],
    createdAt: new Date().toISOString(),
  };

  await enqueue(async () => {
    const requests = await readOcasiiFromDisk();
    requests.push(saved);
    await writeOcasii(requests);
  });

  return saved;
}

export async function acceptOcasie(
  id: string,
  tripId: string,
): Promise<"ok" | "missing" | "closed" | "far"> {
  if (!isOcasieId(id) || !TRIP_ID_PATTERN.test(tripId)) {
    return "missing";
  }

  let result: "ok" | "missing" | "closed" | "far" = "missing";
  await enqueue(async () => {
    const requests = await readOcasiiFromDisk();
    const index = requests.findIndex((request) => request.id === id);
    const current = index >= 0 ? requests[index] : undefined;
    if (!current) {
      result = "missing";
      return;
    }
    if (current.status !== "open") {
      result = "closed";
      return;
    }
    if (!isNearCorridor(current.latitude, current.longitude)) {
      result = "far";
      return;
    }
    requests[index] = {
      ...current,
      status: "accepted",
      acceptedTripId: tripId,
    };
    await writeOcasii(requests);
    result = "ok";
  });
  return result;
}

export async function ignoreOcasie(
  id: string,
  tripId: string,
): Promise<"ok" | "missing" | "closed"> {
  if (!isOcasieId(id) || !TRIP_ID_PATTERN.test(tripId)) {
    return "missing";
  }

  let result: "ok" | "missing" | "closed" = "missing";
  await enqueue(async () => {
    const requests = await readOcasiiFromDisk();
    const index = requests.findIndex((request) => request.id === id);
    const current = index >= 0 ? requests[index] : undefined;
    if (!current) {
      result = "missing";
      return;
    }
    if (current.status !== "open") {
      result = "closed";
      return;
    }
    if (!current.ignoredTripIds.includes(tripId)) {
      requests[index] = {
        ...current,
        ignoredTripIds: [...current.ignoredTripIds, tripId],
      };
      await writeOcasii(requests);
    }
    result = "ok";
  });
  return result;
}

async function readOcasiiFromDisk(): Promise<Ocasie[]> {
  try {
    const raw = await readFile(ocasiiPath, "utf8");
    return parseOcasii(raw);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return [];
    }
    throw error;
  }
}

async function writeOcasii(requests: Ocasie[]): Promise<void> {
  const body = `${JSON.stringify({ requests }, null, 2)}\n`;
  const temporaryPath = `${ocasiiPath}.tmp`;
  await writeFile(temporaryPath, body, "utf8");
  await rename(temporaryPath, ocasiiPath);
}

function parseOcasii(raw: string): Ocasie[] {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.requests)) {
    throw new Error("Ocasii file must contain a requests array.");
  }
  return parsed.requests.flatMap((item) => {
    const request = parseOcasie(item);
    return request ? [request] : [];
  });
}

function parseOcasie(value: unknown): Ocasie | null {
  if (!isRecord(value)) {
    return null;
  }
  const {
    id,
    name,
    headcount,
    note,
    latitude,
    longitude,
    pinSource,
    status,
    acceptedTripId,
    ignoredTripIds,
    createdAt,
  } = value;
  if (typeof id !== "string" || !isOcasieId(id)) {
    return null;
  }
  if (typeof name !== "string" || cleanOcasieName(name) !== name) {
    return null;
  }
  if (typeof headcount !== "number" || parseHeadcount(String(headcount)) !== headcount) {
    return null;
  }
  if (typeof note !== "string" || cleanOcasieNote(note) !== note) {
    return null;
  }
  if (!isStoredCoordinate(latitude, longitude)) {
    return null;
  }
  if (typeof pinSource !== "string" || !isOcasiePinSource(pinSource)) {
    return null;
  }
  if (typeof status !== "string" || !isOcasieStatus(status)) {
    return null;
  }
  if (typeof createdAt !== "string" || createdAt.length === 0) {
    return null;
  }
  const ignored = parseTripIds(ignoredTripIds);
  if (!ignored) {
    return null;
  }
  if (status === "open") {
    if (acceptedTripId !== null) {
      return null;
    }
    return {
      id,
      name,
      headcount,
      note,
      latitude: latitude as number,
      longitude: longitude as number,
      pinSource,
      status,
      acceptedTripId: null,
      ignoredTripIds: ignored,
      createdAt,
    };
  }
  if (typeof acceptedTripId !== "string" || !TRIP_ID_PATTERN.test(acceptedTripId)) {
    return null;
  }
  return {
    id,
    name,
    headcount,
    note,
    latitude: latitude as number,
    longitude: longitude as number,
    pinSource,
    status,
    acceptedTripId,
    ignoredTripIds: ignored,
    createdAt,
  };
}

function parseTripIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !TRIP_ID_PATTERN.test(item) || ids.includes(item)) {
      return null;
    }
    ids.push(item);
  }
  return ids;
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

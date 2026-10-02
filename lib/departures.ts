import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import {
  OPERATOR_LABEL,
  STOPS,
  getTrip,
  isRealisticDuration,
  isStopId,
  listSampleTrips,
  searchTrips,
  type StopId,
  type Trip,
} from "@/lib/catalog";
import { isIsoDate, minutesBetween, todayInBucharest } from "@/lib/format";
import { readLocationMap } from "@/lib/locations";
import { parseLiveLocationUrl } from "@/lib/map-link";
import { readPayments } from "@/lib/payments";
import { seatsAfterPayments } from "@/lib/test-payment";

const catalogPath = path.join(process.cwd(), "data", "catalog.json");

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_PATTERN = /^operator-[a-z0-9-]+$/;

type OperatorTripRecord = {
  id: string;
  label: typeof OPERATOR_LABEL;
  date: string;
  fromStopId: StopId;
  toStopId: StopId;
  departsAt: string;
  arrivesAt: string;
  priceRon: number;
  operatorName: string;
  seatsLeft: number;
  locationUrl: string | null;
};

export type NewOperatorTrip = {
  date: string;
  fromStopId: StopId;
  toStopId: StopId;
  departsAt: string;
  arrivesAt: string;
  priceRon: number;
  operatorName: string;
  seatsLeft: number;
  locationUrl?: string | null;
};

let writeQueue: Promise<void> = Promise.resolve();

// Read from disk on each request so a saved departure shows up without a restart.
export async function listCatalogTrips(today = todayInBucharest()): Promise<Trip[]> {
  await connection();
  const [operatorTrips, locations] = await Promise.all([
    readOperatorTripsFromDisk(),
    readLocationMap(),
  ]);
  const trips = [...listSampleTrips(today), ...operatorTrips.map(toTrip)]
    .map((trip) => applySampleLocation(trip, locations))
    .sort(compareTrips);
  return applyPaidSeats(trips);
}

export async function searchDepartures(
  from: StopId,
  to: StopId,
  date: string,
  today = todayInBucharest(),
): Promise<Trip[]> {
  await connection();
  const [operatorTrips, locations] = await Promise.all([
    readOperatorTripsFromDisk(),
    readLocationMap(),
  ]);
  const added = operatorTrips
    .filter((trip) => trip.fromStopId === from && trip.toStopId === to && trip.date === date)
    .map(toTrip);
  const trips = [...searchTrips(from, to, date, today), ...added]
    .map((trip) => applySampleLocation(trip, locations))
    .sort(compareTrips);
  return applyPaidSeats(trips);
}

export async function getDeparture(id: string, today = todayInBucharest()): Promise<Trip | undefined> {
  const trip = await readRawDeparture(id, today);
  if (!trip) {
    return undefined;
  }
  const [withSeats] = await applyPaidSeats([trip]);
  return withSeats;
}

/** Catalog seats, before TEST payments. */
export async function tripSeatCapacity(id: string, today = todayInBucharest()): Promise<number | null> {
  const trip = await readRawDeparture(id, today);
  return trip ? trip.seatsLeft : null;
}

async function readRawDeparture(id: string, today: string): Promise<Trip | undefined> {
  const sample = getTrip(id, today);
  if (sample) {
    const locations = await readLocationMap();
    return applySampleLocation(sample, locations);
  }
  await connection();
  const operatorTrips = await readOperatorTripsFromDisk();
  const record = operatorTrips.find((trip) => trip.id === id);
  return record ? toTrip(record) : undefined;
}

async function applyPaidSeats(trips: Trip[]): Promise<Trip[]> {
  if (trips.length === 0) {
    return trips;
  }
  const payments = await readPayments();
  return trips.map((trip) => ({
    ...trip,
    seatsLeft: seatsAfterPayments(trip.seatsLeft, payments, trip.id, trip.date),
  }));
}

export async function saveOperatorTrip(input: NewOperatorTrip): Promise<Trip> {
  const record: OperatorTripRecord = {
    id: `operator-${crypto.randomUUID()}`,
    label: OPERATOR_LABEL,
    date: input.date,
    fromStopId: input.fromStopId,
    toStopId: input.toStopId,
    departsAt: input.departsAt,
    arrivesAt: input.arrivesAt,
    priceRon: input.priceRon,
    operatorName: input.operatorName,
    seatsLeft: input.seatsLeft,
    locationUrl: input.locationUrl ?? null,
  };

  await enqueue(async () => {
    const catalog = await readCatalogObject();
    const trips = parseOperatorTrips(catalog.operatorTrips);
    trips.push(record);
    catalog.operatorTrips = trips.map(serializeOperatorTrip);
    await writeCatalog(catalog);
  });

  return toTrip(record);
}

export async function saveOperatorTripLocation(tripId: string, locationUrl: string | null): Promise<boolean> {
  let updated = false;
  await enqueue(async () => {
    const catalog = await readCatalogObject();
    const trips = parseOperatorTrips(catalog.operatorTrips);
    const index = trips.findIndex((trip) => trip.id === tripId);
    if (index === -1) {
      return;
    }
    trips[index] = { ...trips[index], locationUrl };
    catalog.operatorTrips = trips.map(serializeOperatorTrip);
    await writeCatalog(catalog);
    updated = true;
  });
  return updated;
}

function compareTrips(left: Trip, right: Trip): number {
  const byDate = left.date.localeCompare(right.date);
  if (byDate !== 0) {
    return byDate;
  }
  return left.departsAt.localeCompare(right.departsAt);
}

function toTrip(record: OperatorTripRecord): Trip {
  const fromStop = requiredStop(record.fromStopId);
  const toStop = requiredStop(record.toStopId);
  return {
    id: record.id,
    label: OPERATOR_LABEL,
    date: record.date,
    fromStopId: record.fromStopId,
    toStopId: record.toStopId,
    from: fromStop.cityId,
    to: toStop.cityId,
    fromStopName: fromStop.name,
    toStopName: toStop.name,
    departsAt: record.departsAt,
    arrivesAt: record.arrivesAt,
    durationMinutes: minutesBetween(record.departsAt, record.arrivesAt),
    priceRon: record.priceRon,
    operator: record.operatorName,
    seatsLeft: record.seatsLeft,
    locationUrl: record.locationUrl,
  };
}

function applySampleLocation(trip: Trip, locations: ReadonlyMap<string, string>): Trip {
  if (trip.locationUrl || !trip.id.startsWith("sample-")) {
    return trip;
  }
  return { ...trip, locationUrl: locations.get(trip.id) ?? null };
}

function serializeOperatorTrip(record: OperatorTripRecord): OperatorTripRecord {
  if (!record.locationUrl) {
    return { ...record, locationUrl: null };
  }
  return record;
}

function requiredStop(id: StopId) {
  const stop = STOPS.find((item) => item.id === id);
  if (!stop) {
    throw new Error(`Unknown stop ${id}.`);
  }
  return stop;
}

async function readOperatorTripsFromDisk(): Promise<OperatorTripRecord[]> {
  const catalog = await readCatalogObject();
  return parseOperatorTrips(catalog.operatorTrips);
}

async function readCatalogObject(): Promise<Record<string, unknown>> {
  const raw = await readFile(catalogPath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) {
    throw new Error("Catalog must be a JSON object.");
  }
  return parsed;
}

async function writeCatalog(catalog: Record<string, unknown>): Promise<void> {
  const body = `${JSON.stringify(catalog, null, 2)}\n`;
  const temporaryPath = `${catalogPath}.tmp`;
  await writeFile(temporaryPath, body, "utf8");
  await rename(temporaryPath, catalogPath);
}

function parseOperatorTrips(value: unknown): OperatorTripRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const trips: OperatorTripRecord[] = [];
  for (const item of value) {
    const record = parseOperatorTrip(item);
    if (!record || seen.has(record.id)) {
      continue;
    }
    seen.add(record.id);
    trips.push(record);
  }
  return trips;
}

function parseOperatorTrip(value: unknown): OperatorTripRecord | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, label, date, fromStopId, toStopId, departsAt, arrivesAt, priceRon, operatorName, seatsLeft, locationUrl } =
    value;
  if (typeof id !== "string" || !ID_PATTERN.test(id) || label !== OPERATOR_LABEL) {
    return null;
  }
  if (typeof date !== "string" || !isIsoDate(date)) {
    return null;
  }
  if (typeof fromStopId !== "string" || !isStopId(fromStopId)) {
    return null;
  }
  if (typeof toStopId !== "string" || !isStopId(toStopId) || fromStopId === toStopId) {
    return null;
  }
  if (typeof departsAt !== "string" || !TIME_PATTERN.test(departsAt)) {
    return null;
  }
  if (typeof arrivesAt !== "string" || !TIME_PATTERN.test(arrivesAt)) {
    return null;
  }
  try {
    const minutes = minutesBetween(departsAt, arrivesAt);
    if (!isRealisticDuration(fromStopId, toStopId, minutes)) {
      return null;
    }
  } catch {
    return null;
  }
  if (
    typeof priceRon !== "number" ||
    !Number.isInteger(priceRon) ||
    priceRon < 1 ||
    priceRon > 999
  ) {
    return null;
  }
  if (typeof operatorName !== "string") {
    return null;
  }
  const name = operatorName.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 60) {
    return null;
  }
  if (
    typeof seatsLeft !== "number" ||
    !Number.isInteger(seatsLeft) ||
    seatsLeft < 0 ||
    seatsLeft > 80
  ) {
    return null;
  }
  return {
    id,
    label: OPERATOR_LABEL,
    date,
    fromStopId,
    toStopId,
    departsAt,
    arrivesAt,
    priceRon,
    operatorName: name,
    seatsLeft,
    locationUrl: storedLocationUrl(locationUrl),
  };
}

function storedLocationUrl(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const parsed = parseLiveLocationUrl(value);
  return parsed === "invalid" ? null : parsed;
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

import rawCatalog from "@/data/catalog.json";
import { CITIES, isCityId, type CityId } from "@/lib/corridor";
import { addDays, minutesBetween, todayInBucharest } from "@/lib/format";

export const SAMPLE_LABEL = "SAMPLE" as const;
export const OPERATOR_LABEL = "OPERATOR" as const;
export type TripLabel = typeof SAMPLE_LABEL | typeof OPERATOR_LABEL;

/** dayOffset 0 is today in Europe/Bucharest. 0–6 is the next 7 days. */
export const SAMPLE_WINDOW_DAYS = 7;

const STOP_IDS = ["bucharest-militari", "ploiesti-gara-de-sud", "sinaia"] as const;

export type StopId = (typeof STOP_IDS)[number];

const EXPECTED_STOPS: Record<StopId, { cityId: CityId; name: string }> = {
  "bucharest-militari": { cityId: "bucharest", name: "București Militari" },
  "ploiesti-gara-de-sud": { cityId: "ploiesti", name: "Ploiești Gara de Sud" },
  sinaia: { cityId: "sinaia", name: "Sinaia" },
};

const REALISTIC_MINUTES: Record<CityId, Partial<Record<CityId, readonly [number, number]>>> = {
  bucharest: { ploiesti: [70, 110], sinaia: [120, 170] },
  ploiesti: { bucharest: [70, 110], sinaia: [55, 95] },
  sinaia: { bucharest: [120, 170], ploiesti: [55, 95] },
};

export type Stop = {
  id: StopId;
  cityId: CityId;
  name: string;
  label: typeof SAMPLE_LABEL;
};

export type Operator = {
  id: string;
  name: string;
  label: typeof SAMPLE_LABEL;
};

type StoredTrip = {
  id: string;
  label: typeof SAMPLE_LABEL;
  dayOffset: number;
  fromStopId: StopId;
  toStopId: StopId;
  departsAt: string;
  arrivesAt: string;
  priceRon: number;
  operatorId: string;
  seatsLeft: number;
};

export type Trip = {
  id: string;
  label: TripLabel;
  date: string;
  fromStopId: StopId;
  toStopId: StopId;
  from: CityId;
  to: CityId;
  fromStopName: string;
  toStopName: string;
  departsAt: string;
  arrivesAt: string;
  durationMinutes: number;
  priceRon: number;
  operator: string;
  seatsLeft: number;
  locationUrl: string | null;
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const TRIP_ID_PATTERN = /^sample-[a-z0-9-]+$/;

const parsed = parseCatalog(rawCatalog);

export const STOPS: readonly Stop[] = parsed.stops;
const OPERATORS: readonly Operator[] = parsed.operators;
const STORED_TRIPS: readonly StoredTrip[] = parsed.trips;

const STOP_BY_ID = new Map(STOPS.map((stop) => [stop.id, stop]));
const STOP_BY_CITY = new Map(STOPS.map((stop) => [stop.cityId, stop]));
const OPERATOR_BY_ID = new Map(OPERATORS.map((operator) => [operator.id, operator]));

export function isStopId(value: string): value is StopId {
  return (STOP_IDS as readonly string[]).includes(value);
}

export function resolveStopId(value: string): StopId | undefined {
  if (isStopId(value)) {
    return value;
  }
  if (isCityId(value)) {
    return STOP_BY_CITY.get(value)?.id;
  }
  return undefined;
}

export function stopName(id: StopId): string {
  return requiredStop(id).name;
}

export function listSampleTrips(today = todayInBucharest()): Trip[] {
  return STORED_TRIPS.map((trip) => materialize(trip, today)).sort(compareTrips);
}

export function isRealisticDuration(from: StopId, to: StopId, minutes: number): boolean {
  const range = REALISTIC_MINUTES[EXPECTED_STOPS[from].cityId][EXPECTED_STOPS[to].cityId];
  return Boolean(range && minutes >= range[0] && minutes <= range[1]);
}

export function searchTrips(
  from: StopId,
  to: StopId,
  date: string,
  today = todayInBucharest(),
): Trip[] {
  return STORED_TRIPS.filter((trip) => trip.fromStopId === from && trip.toStopId === to)
    .map((trip) => materialize(trip, today))
    .filter((trip) => trip.date === date)
    .sort(compareTrips);
}

function compareTrips(left: Trip, right: Trip): number {
  const byDate = left.date.localeCompare(right.date);
  if (byDate !== 0) {
    return byDate;
  }
  return left.departsAt.localeCompare(right.departsAt);
}

export function getTrip(id: string, today = todayInBucharest()): Trip | undefined {
  const stored = STORED_TRIPS.find((trip) => trip.id === id);
  if (!stored) {
    return undefined;
  }
  return materialize(stored, today);
}

function materialize(trip: StoredTrip, today: string): Trip {
  const fromStop = requiredStop(trip.fromStopId);
  const toStop = requiredStop(trip.toStopId);
  const operator = OPERATOR_BY_ID.get(trip.operatorId);
  if (!operator) {
    fail(`Trip ${trip.id} has an unknown operator.`);
  }
  return {
    id: trip.id,
    label: trip.label,
    date: addDays(today, trip.dayOffset),
    fromStopId: trip.fromStopId,
    toStopId: trip.toStopId,
    from: fromStop.cityId,
    to: toStop.cityId,
    fromStopName: fromStop.name,
    toStopName: toStop.name,
    departsAt: trip.departsAt,
    arrivesAt: trip.arrivesAt,
    durationMinutes: minutesBetween(trip.departsAt, trip.arrivesAt),
    priceRon: trip.priceRon,
    operator: operator.name,
    seatsLeft: trip.seatsLeft,
    locationUrl: null,
  };
}

function requiredStop(id: StopId): Stop {
  const stop = STOP_BY_ID.get(id);
  if (!stop) {
    fail(`Unknown stop ${id}.`);
  }
  return stop;
}

function parseCatalog(input: unknown): {
  stops: Stop[];
  operators: Operator[];
  trips: StoredTrip[];
} {
  if (!isRecord(input)) {
    fail("Catalog must be a JSON object.");
  }
  if (input.label !== SAMPLE_LABEL) {
    fail("Catalog label must be SAMPLE.");
  }
  const stops = parseStops(input.stops);
  const operators = parseOperators(input.operators);
  const trips = parseTrips(input.trips, operators);
  assertBothDirections(trips);
  assertWindowCovered(trips);
  return { stops, operators, trips };
}

function parseStops(value: unknown): Stop[] {
  if (!Array.isArray(value)) {
    fail("stops must be an array.");
  }
  const stops = value.map(parseStop);
  if (stops.length !== CITIES.length) {
    fail(`Expected ${CITIES.length} stops.`);
  }
  const ordered = STOP_IDS.map((id) => {
    const matches = stops.filter((stop) => stop.id === id);
    if (matches.length !== 1) {
      fail(`Expected one ${id} stop.`);
    }
    const stop = matches[0];
    const expected = EXPECTED_STOPS[id];
    if (stop.cityId !== expected.cityId || stop.name !== expected.name) {
      fail(`Stop ${id} must be ${expected.name} (${expected.cityId}).`);
    }
    return stop;
  });
  return ordered;
}

function parseStop(value: unknown): Stop {
  if (!isRecord(value) || typeof value.id !== "string") {
    fail("Each stop needs an id.");
  }
  if (!isStopId(value.id)) {
    fail(`Unknown stop id ${value.id}.`);
  }
  if (value.label !== SAMPLE_LABEL) {
    fail(`Stop ${value.id} must be labeled SAMPLE.`);
  }
  if (typeof value.name !== "string" || typeof value.cityId !== "string" || !isCityId(value.cityId)) {
    fail(`Stop ${value.id} is outside the corridor.`);
  }
  return {
    id: value.id,
    cityId: value.cityId,
    name: value.name,
    label: SAMPLE_LABEL,
  };
}

function parseOperators(value: unknown): Operator[] {
  if (!Array.isArray(value) || value.length !== 2) {
    fail("Expected two operators.");
  }
  const operators = value.map(parseOperator);
  const ids = new Set(operators.map((operator) => operator.id));
  if (ids.size !== operators.length) {
    fail("Operator ids must be unique.");
  }
  return operators;
}

function parseOperator(value: unknown): Operator {
  if (!isRecord(value)) {
    fail("Operator must be an object.");
  }
  const { id, name, label } = value;
  if (typeof id !== "string" || !/^[a-z0-9-]+$/.test(id)) {
    fail("Operator id is invalid.");
  }
  if (typeof name !== "string" || !name.includes(SAMPLE_LABEL) || label !== SAMPLE_LABEL) {
    fail(`Operator ${id} must be labeled SAMPLE.`);
  }
  return { id, name, label: SAMPLE_LABEL };
}

function parseTrips(value: unknown, operators: readonly Operator[]): StoredTrip[] {
  if (!Array.isArray(value) || value.length !== 10) {
    fail("Expected ten trips.");
  }
  const operatorIds = new Set(operators.map((operator) => operator.id));
  const trips = value.map((item) => parseTrip(item, operatorIds));
  const ids = new Set(trips.map((trip) => trip.id));
  if (ids.size !== trips.length) {
    fail("Trip ids must be unique.");
  }
  return trips;
}

function parseTrip(value: unknown, operatorIds: ReadonlySet<string>): StoredTrip {
  if (!isRecord(value)) {
    fail("Trip must be an object.");
  }
  const id = value.id;
  if (typeof id !== "string" || !TRIP_ID_PATTERN.test(id)) {
    fail("Trip id must start with sample-.");
  }
  if (value.label !== SAMPLE_LABEL) {
    fail(`Trip ${id} must be labeled SAMPLE.`);
  }
  if (
    typeof value.dayOffset !== "number" ||
    !Number.isInteger(value.dayOffset) ||
    value.dayOffset < 0 ||
    value.dayOffset >= SAMPLE_WINDOW_DAYS
  ) {
    fail(`Trip ${id} must fall in the next ${SAMPLE_WINDOW_DAYS} days.`);
  }
  if (typeof value.fromStopId !== "string" || !isStopId(value.fromStopId)) {
    fail(`Trip ${id} has an unknown origin stop.`);
  }
  if (typeof value.toStopId !== "string" || !isStopId(value.toStopId)) {
    fail(`Trip ${id} has an unknown destination stop.`);
  }
  if (value.fromStopId === value.toStopId) {
    fail(`Trip ${id} uses the same stop twice.`);
  }
  if (typeof value.departsAt !== "string" || !TIME_PATTERN.test(value.departsAt)) {
    fail(`Trip ${id} has an invalid departure.`);
  }
  if (typeof value.arrivesAt !== "string" || !TIME_PATTERN.test(value.arrivesAt)) {
    fail(`Trip ${id} has an invalid arrival.`);
  }
  const durationMinutes = minutesBetween(value.departsAt, value.arrivesAt);
  assertRealisticDuration(value.fromStopId, value.toStopId, durationMinutes);
  if (
    typeof value.priceRon !== "number" ||
    !Number.isInteger(value.priceRon) ||
    value.priceRon < 25 ||
    value.priceRon > 45
  ) {
    fail(`Trip ${id} price must be 25–45 RON.`);
  }
  if (typeof value.operatorId !== "string" || !operatorIds.has(value.operatorId)) {
    fail(`Trip ${id} has an unknown operator.`);
  }
  if (
    typeof value.seatsLeft !== "number" ||
    !Number.isInteger(value.seatsLeft) ||
    value.seatsLeft < 0
  ) {
    fail(`Trip ${id} has invalid seats.`);
  }
  return {
    id,
    label: SAMPLE_LABEL,
    dayOffset: value.dayOffset,
    fromStopId: value.fromStopId,
    toStopId: value.toStopId,
    departsAt: value.departsAt,
    arrivesAt: value.arrivesAt,
    priceRon: value.priceRon,
    operatorId: value.operatorId,
    seatsLeft: value.seatsLeft,
  };
}

function assertRealisticDuration(from: StopId, to: StopId, minutes: number): void {
  if (!isRealisticDuration(from, to, minutes)) {
    fail(`Unrealistic duration ${minutes} min for ${from} → ${to}.`);
  }
}

function assertBothDirections(trips: readonly StoredTrip[]): void {
  const pairs = new Set(trips.map((trip) => `${trip.fromStopId}>${trip.toStopId}`));
  for (const pair of pairs) {
    const [from, to] = pair.split(">");
    if (!pairs.has(`${to}>${from}`)) {
      fail(`Missing the return trip for ${from} → ${to}.`);
    }
  }
}

function assertWindowCovered(trips: readonly StoredTrip[]): void {
  const days = new Set(trips.map((trip) => trip.dayOffset));
  for (let day = 0; day < SAMPLE_WINDOW_DAYS; day += 1) {
    if (!days.has(day)) {
      fail(`No SAMPLE trip on day ${day} of the next ${SAMPLE_WINDOW_DAYS} days.`);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(`Sample catalog: ${message}`);
}

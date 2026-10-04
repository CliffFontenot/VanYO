import { CITIES } from "@/lib/corridor";
import { addDays, minutesBetween, todayInBucharest } from "@/lib/format";
import { distanceMeters } from "@/lib/phone-position";
import { isCityId, placeById, type CityId } from "@/lib/places";

export const SAMPLE_LABEL = "SAMPLE" as const;
export const OPERATOR_LABEL = "OPERATOR" as const;
export type TripLabel = typeof SAMPLE_LABEL | typeof OPERATOR_LABEL;

/** dayOffset 0 is today in Europe/Bucharest. 0–6 is the next 7 days. */
export const SAMPLE_WINDOW_DAYS = 7;

export const CATALOG_STOP_IDS = ["bucharest-militari", "ploiesti-gara-de-sud", "sinaia"] as const;

export type CatalogStopId = (typeof CATALOG_STOP_IDS)[number];

/** A catalog stop, or the anchor stop of any other place (`place-<city id>`). */
export type StopId = string;

const CATALOG_CITIES = ["bucharest", "ploiesti", "sinaia"] as const;

const EXPECTED_STOPS: Record<CatalogStopId, { cityId: CityId; name: string }> = {
  "bucharest-militari": { cityId: "bucharest", name: "București Militari" },
  "ploiesti-gara-de-sud": { cityId: "ploiesti", name: "Ploiești Gara de Sud" },
  sinaia: { cityId: "sinaia", name: "Sinaia" },
};

const CATALOG_PINS: Record<CatalogStopId, { latitude: number; longitude: number }> = {
  "bucharest-militari": { latitude: 44.4345, longitude: 26.0188 },
  "ploiesti-gara-de-sud": { latitude: 44.9233, longitude: 26.0167 },
  sinaia: { latitude: 45.3494, longitude: 25.5514 },
};

/** The original corridor keeps these ranges. Other pairs use a distance estimate. */
const CORRIDOR_RANGES: Record<string, readonly [number, number]> = {
  "bucharest|ploiesti": [70, 110],
  "ploiesti|bucharest": [70, 110],
  "bucharest|sinaia": [120, 170],
  "sinaia|bucharest": [120, 170],
  "ploiesti|sinaia": [55, 95],
  "sinaia|ploiesti": [55, 95],
};

const ROAD_FACTOR = 1.3;
const MINIBUS_KMH = 70;
const MIN_DRIVE_MINUTES = 15;
const MAX_DRIVE_MINUTES = 16 * 60;

export type Stop = {
  id: CatalogStopId;
  cityId: CityId;
  name: string;
  label: typeof SAMPLE_LABEL;
};

export type KnownStop = {
  id: StopId;
  cityId: CityId;
  name: string;
  latitude: number;
  longitude: number;
};

export type Operator = {
  id: string;
  name: string;
  label: typeof SAMPLE_LABEL;
};

export type StoredSampleTrip = {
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

/** Fare and free seats for one boarding stop to a later drop-off. The full-trip price stays on `priceRon`. */
export type TripSegmentQuote = {
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  fromToken: string;
  toToken: string;
  priceRon: number;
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
  /** Capacity in stored rows. Lists reduce it to seats free on the relevant segment. */
  seatsLeft: number;
  locationUrl: string | null;
  /** Ordered calls, including the destination. Null uses the stops between the cities. */
  itinerary: { id: string; name: string; cityId: string }[] | null;
  /** Driver departure that owns fare overrides. SAMPLE trips have none. */
  departureId: string | null;
  /** Set on search rows. Absent on the admin list, which keeps the whole-trip price. */
  segment?: TripSegmentQuote;
  /** How close a searched locality is, and which stop the rider uses. */
  passNote?: string;
  listingStatus: "public" | "pending" | "rejected";
};

export type ParsedCatalog = {
  stops: Stop[];
  operators: Operator[];
  trips: StoredSampleTrip[];
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const TRIP_ID_PATTERN = /^sample-[a-z0-9-]+$/;

export const STOPS: readonly Stop[] = CATALOG_STOP_IDS.map((id) => {
  const expected = EXPECTED_STOPS[id];
  return {
    id,
    cityId: expected.cityId,
    name: expected.name,
    label: SAMPLE_LABEL,
  };
});

export function isCatalogCity(cityId: string): boolean {
  return (CATALOG_CITIES as readonly string[]).includes(cityId);
}

export function isCatalogStopId(value: string): value is CatalogStopId {
  return (CATALOG_STOP_IDS as readonly string[]).includes(value);
}

export function anchorStopId(cityId: string): string {
  return `place-${cityId}`;
}

/** Catalog stop for the original three cities. One anchor stop for every other place. */
export function endpointStopId(cityId: string): StopId | undefined {
  if (!isCityId(cityId)) {
    return undefined;
  }
  if (cityId === "bucharest") {
    return "bucharest-militari";
  }
  if (cityId === "ploiesti") {
    return "ploiesti-gara-de-sud";
  }
  if (cityId === "sinaia") {
    return "sinaia";
  }
  return anchorStopId(cityId);
}

export function knownStop(id: string): KnownStop | undefined {
  if (isCatalogStopId(id)) {
    const expected = EXPECTED_STOPS[id];
    const pin = CATALOG_PINS[id];
    return {
      id,
      cityId: expected.cityId,
      name: expected.name,
      latitude: pin.latitude,
      longitude: pin.longitude,
    };
  }
  if (!id.startsWith("place-")) {
    return undefined;
  }
  const cityId = id.slice("place-".length);
  if (!isCityId(cityId) || isCatalogCity(cityId)) {
    return undefined;
  }
  const place = placeById(cityId);
  if (!place) {
    return undefined;
  }
  return {
    id,
    cityId: place.id,
    name: place.name,
    latitude: place.latitude,
    longitude: place.longitude,
  };
}

export function isStopId(value: string): value is StopId {
  return knownStop(value) !== undefined;
}

export function resolveStopId(value: string): StopId | undefined {
  const text = value.trim();
  if (isCatalogStopId(text)) {
    return text;
  }
  if (isCityId(text)) {
    return endpointStopId(text);
  }
  if (isStopId(text)) {
    return text;
  }
  return undefined;
}

export function stopName(id: StopId): string {
  return knownStop(id)?.name ?? id;
}

export function cityOfStop(id: string): CityId | null {
  return knownStop(id)?.cityId ?? null;
}

/** Haversine kilometres times a road factor, at a minibus speed, inside sane bounds. */
export function estimateDriveMinutes(from: StopId, to: StopId): number | null {
  const start = knownStop(from);
  const end = knownStop(to);
  if (!start || !end || start.cityId === end.cityId) {
    return null;
  }
  const kilometres = (distanceMeters(start, end) / 1000) * ROAD_FACTOR;
  const minutes = Math.round((kilometres / MINIBUS_KMH) * 60);
  return Math.min(MAX_DRIVE_MINUTES, Math.max(MIN_DRIVE_MINUTES, minutes));
}

export function durationBounds(from: StopId, to: StopId): readonly [number, number] | null {
  const start = knownStop(from);
  const end = knownStop(to);
  if (!start || !end || start.cityId === end.cityId) {
    return null;
  }
  const corridor = CORRIDOR_RANGES[`${start.cityId}|${end.cityId}`];
  if (corridor) {
    return corridor;
  }
  const estimate = estimateDriveMinutes(from, to);
  if (estimate === null) {
    return null;
  }
  const low = Math.max(MIN_DRIVE_MINUTES, Math.round(estimate * 0.6));
  const high = Math.min(MAX_DRIVE_MINUTES, Math.max(low + 10, Math.round(estimate * 1.4)));
  return [low, high];
}

export function isRealisticDuration(from: StopId, to: StopId, minutes: number): boolean {
  const range = durationBounds(from, to);
  return Boolean(range && Number.isInteger(minutes) && minutes >= range[0] && minutes <= range[1]);
}

/**
 * Planned minutes when the driving cache has no duration.
 * Corridor pairs stay on the middle of the existing range.
 */
export function corridorDurationMinutes(from: StopId, to: StopId): number | null {
  const start = knownStop(from);
  const end = knownStop(to);
  if (!start || !end || start.cityId === end.cityId) {
    return null;
  }
  const corridor = CORRIDOR_RANGES[`${start.cityId}|${end.cityId}`];
  if (corridor) {
    return Math.round((corridor[0] + corridor[1]) / 2);
  }
  return estimateDriveMinutes(from, to);
}

/** Pull a driving duration into the accepted range so a saved trip is not dropped later. */
export function clampDuration(from: StopId, to: StopId, minutes: number): number | null {
  const range = durationBounds(from, to);
  if (!range || !Number.isFinite(minutes)) {
    return null;
  }
  return Math.min(range[1], Math.max(range[0], Math.round(minutes)));
}

export function materializeSampleTrip(
  trip: StoredSampleTrip,
  operatorName: string,
  today = todayInBucharest(),
): Trip {
  const fromStop = requiredStop(trip.fromStopId);
  const toStop = requiredStop(trip.toStopId);
  if (!operatorName) {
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
    operator: operatorName,
    seatsLeft: trip.seatsLeft,
    locationUrl: null,
    itinerary: null,
    departureId: null,
    listingStatus: "public",
  };
}

export function parseCatalog(input: unknown): ParsedCatalog {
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

function requiredStop(id: StopId): KnownStop {
  const stop = knownStop(id);
  if (!stop) {
    fail(`Unknown stop ${id}.`);
  }
  return stop;
}

function parseStops(value: unknown): Stop[] {
  if (!Array.isArray(value)) {
    fail("stops must be an array.");
  }
  const stops = value.map(parseStop);
  if (stops.length !== CITIES.length) {
    fail(`Expected ${CITIES.length} stops.`);
  }
  const ordered = CATALOG_STOP_IDS.map((id) => {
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
  if (!isCatalogStopId(value.id)) {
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

function parseTrips(value: unknown, operators: readonly Operator[]): StoredSampleTrip[] {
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

function parseTrip(value: unknown, operatorIds: ReadonlySet<string>): StoredSampleTrip {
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

function assertBothDirections(trips: readonly StoredSampleTrip[]): void {
  const pairs = new Set(trips.map((trip) => `${trip.fromStopId}>${trip.toStopId}`));
  for (const pair of pairs) {
    const [from, to] = pair.split(">");
    if (!pairs.has(`${to}>${from}`)) {
      fail(`Missing the return trip for ${from} → ${to}.`);
    }
  }
}

function assertWindowCovered(trips: readonly StoredSampleTrip[]): void {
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

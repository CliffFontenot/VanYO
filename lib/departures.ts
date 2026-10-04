import { connection } from "next/server";
import { clientIp } from "@/lib/drive-access";
import { scheduleLocalityDemand } from "@/lib/demand";
import { matchLocalityLeg } from "@/lib/locality-match";
import { geometriesForTrips } from "@/lib/route-geometry";
import {
  OPERATOR_LABEL,
  getTrip,
  isRealisticDuration,
  isStopId,
  knownStop,
  listSampleTrips,
  type StopId,
  type Trip,
} from "@/lib/catalog";
import { cityOfStop, endpointStopId } from "@/lib/catalog-shared";
import { ensureCityStop } from "@/lib/city-stop";
import { query } from "@/lib/db";
import { extendShortDepartures } from "@/lib/drivers";
import { addDays, isIsoDate, minutesBetween, todayInBucharest } from "@/lib/format";
import { shownStops } from "@/lib/route-stops";
import { itineraryCovers, type SearchEnd } from "@/lib/trip-match";
import { readLocationMap } from "@/lib/locations";
import { parseLiveLocationUrl } from "@/lib/map-link";
import { readBoardings } from "@/lib/boardings";
import { readPayments } from "@/lib/payments";
import { attachSearchQuotes, wholeTripSeats } from "@/lib/segment-fares";
import { seatHoldsForTrip } from "@/lib/segment-seats";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_PATTERN = /^operator-[a-z0-9-]+$/;

export type OperatorTripRecord = {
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
  status: string | null;
  routeId: string | null;
  departureId: string | null;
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

type OperatorRow = {
  id: string;
  service_date: string | null;
  from_stop_id: string;
  to_stop_id: string;
  departs_at: string;
  arrives_at: string;
  price_ron: number;
  operator_name: string | null;
  seats_left: number;
  location_url: string | null;
  status: string | null;
  route_id: string | null;
  departure_id: string | null;
};

// Read from Postgres on each request so a saved departure shows up without a restart.
export async function listCatalogTrips(today = todayInBucharest()): Promise<Trip[]> {
  await connection();
  const [sampleTrips, operatorTrips, locations] = await Promise.all([
    listSampleTrips(today),
    readOperatorTrips(),
    readLocationMap(),
  ]);
  const listed = await withItineraries(
    operatorTrips.map((record) => ({ trip: toTrip(record), routeId: record.routeId, departureId: record.departureId })),
  );
  const trips = [...sampleTrips, ...listed]
    .map((trip) => applySampleLocation(trip, locations))
    .sort(compareTrips);
  return applyPaidSeats(trips);
}

export async function searchDepartures(
  from: SearchEnd,
  to: SearchEnd,
  date: string,
  today = todayInBucharest(),
  options?: { demand?: boolean },
): Promise<Trip[]> {
  await connection();
  const localitySearch = from.kind === "locality" || to.kind === "locality";
  const fromStop = endpointStopId(from.cityId);
  const toStop = endpointStopId(to.cityId);
  if (!localitySearch && fromStop && toStop && fromStop !== toStop) {
    try {
      await extendShortDepartures(fromStop, toStop, today);
    } catch {
      console.error("[horizon] could not extend departures");
    }
  }
  const [sampleTrips, operatorTrips, locations] = await Promise.all([
    listSampleTrips(today),
    readOperatorTrips(),
    readLocationMap(),
  ]);
  const dated = operatorTrips.filter((trip) => trip.date === date);
  const added = await withItineraries(
    dated.map((record) => ({ trip: toTrip(record), routeId: record.routeId, departureId: record.departureId })),
  );
  const pool = [...sampleTrips.filter((trip) => trip.date === date), ...added];
  let matched: Trip[];
  let legs: Map<string, { fromStopId: string; toStopId: string }> | undefined;
  if (localitySearch) {
    const geometries = await geometriesForTrips(pool);
    legs = new Map();
    matched = [];
    for (const trip of pool) {
      const geometry = geometries.get(trip.id);
      if (!geometry) {
        continue;
      }
      const leg = matchLocalityLeg(geometry, from, to);
      if (!leg) {
        continue;
      }
      matched.push({ ...trip, passNote: leg.note });
      legs.set(trip.id, { fromStopId: leg.fromStopId, toStopId: leg.toStopId });
    }
    if (options?.demand !== false) {
      const localityIds = [from, to].flatMap((end) =>
        end.kind === "locality" && end.localityId ? [end.localityId] : [],
      );
      const ip = await clientIp();
      scheduleLocalityDemand({ localityIds, ip, day: today });
    }
  } else {
    matched = pool.filter((trip) => itineraryCovers(shownStops(trip), from, to));
  }
  const trips = matched.map((trip) => applySampleLocation(trip, locations)).sort(compareTrips);
  return attachSearchQuotes(trips, from, to, legs);
}

/** Public trips in the next 7 days. Does not extend the horizon. */
export async function listPublicTripsInWindow(today = todayInBucharest()): Promise<Trip[]> {
  await connection();
  const end = addDays(today, 6);
  const [sampleTrips, operatorTrips, locations] = await Promise.all([
    listSampleTrips(today),
    readOperatorTrips(),
    readLocationMap(),
  ]);
  const listed = await withItineraries(
    operatorTrips.map((record) => ({ trip: toTrip(record), routeId: record.routeId, departureId: record.departureId })),
  );
  return [...sampleTrips, ...listed]
    .map((trip) => applySampleLocation(trip, locations))
    .filter((trip) => trip.date >= today && trip.date <= end && trip.listingStatus === "public");
}

export async function getDeparture(id: string, today = todayInBucharest()): Promise<Trip | undefined> {
  await connection();
  return loadDeparture(id, today, false);
}

/** Drive pages include a driver's pending trip. Rider search does not. */
export async function getDriveDeparture(id: string, today = todayInBucharest()): Promise<Trip | undefined> {
  await connection();
  return loadDeparture(id, today, true);
}

async function loadDeparture(
  id: string,
  today: string,
  includeUnlisted: boolean,
): Promise<Trip | undefined> {
  const trip = await readRawDeparture(id, today, includeUnlisted);
  if (!trip) {
    return undefined;
  }
  const [withSeats] = await applyPaidSeats([trip]);
  return withSeats;
}

/** Catalog seats, before TEST payments. */
export async function tripSeatCapacity(id: string, today = todayInBucharest()): Promise<number | null> {
  await connection();
  const trip = await readRawDeparture(id, today, false);
  return trip ? trip.seatsLeft : null;
}

async function readRawDeparture(
  id: string,
  today: string,
  includeUnlisted: boolean,
): Promise<Trip | undefined> {
  const sample = await getTrip(id, today);
  if (sample) {
    const locations = await readLocationMap();
    return applySampleLocation(sample, locations);
  }
  const record = await readOperatorTripById(id);
  if (!record || (!includeUnlisted && !isListedStatus(record.status))) {
    return undefined;
  }
  const [trip] = await withItineraries([{ trip: toTrip(record), routeId: record.routeId, departureId: record.departureId }]);
  return trip;
}

/** Seats free on the whole trip: capacity minus the busiest leg. */
async function applyPaidSeats(trips: Trip[]): Promise<Trip[]> {
  if (trips.length === 0) {
    return trips;
  }
  const [payments, boardings] = await Promise.all([readPayments(), readBoardings()]);
  return trips.map((trip) => ({
    ...trip,
    seatsLeft: wholeTripSeats(trip, seatHoldsForTrip(trip.id, trip.date, payments, boardings)),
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
    status: null,
    routeId: null,
    departureId: null,
  };

  await query(async (sql) => {
    const fromCity = cityOfStop(record.fromStopId);
    const toCity = cityOfStop(record.toStopId);
    if (fromCity) {
      await ensureCityStop(sql, fromCity);
    }
    if (toCity) {
      await ensureCityStop(sql, toCity);
    }
    await sql`
      INSERT INTO trips (
        id, label, day_offset, service_date, from_stop_id, to_stop_id,
        departs_at, arrives_at, price_ron, operator_id, operator_name,
        seats_left, location_url
      ) VALUES (
        ${record.id}, ${OPERATOR_LABEL}, ${null}, ${record.date},
        ${record.fromStopId}, ${record.toStopId}, ${record.departsAt}, ${record.arrivesAt},
        ${record.priceRon}, ${null}, ${record.operatorName}, ${record.seatsLeft},
        ${record.locationUrl}
      )
    `;
  });

  return toTrip(record);
}

export async function saveOperatorTripLocation(tripId: string, locationUrl: string | null): Promise<boolean> {
  const rows = await query(
    (sql) => sql<{ id: string }[]>`
      UPDATE trips
      SET location_url = ${locationUrl}
      WHERE id = ${tripId} AND label = ${OPERATOR_LABEL}
      RETURNING id
    `,
  );
  return rows.length > 0;
}

export function parseOperatorTrips(value: unknown): OperatorTripRecord[] {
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
    itinerary: null,
    departureId: null,
    listingStatus: listingStatus(record.status),
  };
}

function applySampleLocation(trip: Trip, locations: ReadonlyMap<string, string>): Trip {
  if (trip.locationUrl || !trip.id.startsWith("sample-")) {
    return trip;
  }
  return { ...trip, locationUrl: locations.get(trip.id) ?? null };
}

function requiredStop(id: StopId) {
  const stop = knownStop(id);
  if (!stop) {
    throw new Error(`Unknown stop ${id}.`);
  }
  return stop;
}

async function readOperatorTrips(): Promise<OperatorTripRecord[]> {
  const rows = await query(
    (sql) => sql<OperatorRow[]>`
      SELECT
        id, service_date, from_stop_id, to_stop_id, departs_at, arrives_at,
        price_ron, operator_name, seats_left, location_url, status, route_id, departure_id
      FROM trips
      WHERE label = ${OPERATOR_LABEL}
        AND (status IS NULL OR status = 'approved')
      ORDER BY id
    `,
  );
  const trips: OperatorTripRecord[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const record = parseOperatorTrip({
      id: row.id,
      label: OPERATOR_LABEL,
      date: row.service_date,
      fromStopId: row.from_stop_id,
      toStopId: row.to_stop_id,
      departsAt: row.departs_at,
      arrivesAt: row.arrives_at,
      priceRon: row.price_ron,
      operatorName: row.operator_name,
      seatsLeft: row.seats_left,
      locationUrl: row.location_url,
    });
    if (!record || seen.has(record.id)) {
      continue;
    }
    seen.add(record.id);
    trips.push({
      ...record,
      status: listedStatus(row.status),
      routeId: row.route_id,
      departureId: row.departure_id,
    });
  }
  return trips;
}

async function readOperatorTripById(id: string): Promise<OperatorTripRecord | null> {
  const rows = await query(
    (sql) => sql<OperatorRow[]>`
      SELECT
        id, service_date, from_stop_id, to_stop_id, departs_at, arrives_at,
        price_ron, operator_name, seats_left, location_url, status, route_id, departure_id
      FROM trips
      WHERE id = ${id} AND label = ${OPERATOR_LABEL}
    `,
  );
  const row = rows[0];
  if (!row) {
    return null;
  }
  const record = parseOperatorTrip({
    id: row.id,
    label: OPERATOR_LABEL,
    date: row.service_date,
    fromStopId: row.from_stop_id,
    toStopId: row.to_stop_id,
    departsAt: row.departs_at,
    arrivesAt: row.arrives_at,
    priceRon: row.price_ron,
    operatorName: row.operator_name,
    seatsLeft: row.seats_left,
    locationUrl: row.location_url,
  });
  if (!record) {
    return null;
  }
  return { ...record, status: listedStatus(row.status), routeId: row.route_id, departureId: row.departure_id };
}

function listedStatus(status: string | null): string | null {
  if (status === "pending" || status === "approved" || status === "rejected") {
    return status;
  }
  return null;
}

function isListedStatus(status: string | null): boolean {
  return status === null || status === "approved";
}

function listingStatus(status: string | null): Trip["listingStatus"] {
  if (status === "pending" || status === "rejected") {
    return status;
  }
  return "public";
}

async function withItineraries(
  entries: { trip: Trip; routeId: string | null; departureId: string | null }[],
): Promise<Trip[]> {
  const departureIds = entries.flatMap((entry) => (entry.departureId ? [entry.departureId] : []));
  const routeIds = entries.flatMap((entry) => (!entry.departureId && entry.routeId ? [entry.routeId] : []));
  const grouped = new Map<string, { id: string; name: string; cityId: string }[]>();
  if (departureIds.length > 0) {
    const rows = await query(
      (sql) => sql<{ owner_id: string; stop_id: string; name: string; city_id: string }[]>`
        SELECT ds.departure_id AS owner_id, ds.stop_id, s.name, s.city_id
        FROM driver_departure_stops ds
        JOIN stops s ON s.id = ds.stop_id
        WHERE ds.departure_id IN ${sql(departureIds)}
        ORDER BY ds.departure_id, ds.position
      `,
    );
    for (const row of rows) {
      const list = grouped.get(row.owner_id) ?? [];
      list.push({ id: row.stop_id, name: row.name, cityId: row.city_id });
      grouped.set(row.owner_id, list);
    }
  }
  if (routeIds.length > 0) {
    const rows = await query(
      (sql) => sql<{ owner_id: string; stop_id: string; name: string; city_id: string }[]>`
        SELECT rs.route_id AS owner_id, rs.stop_id, s.name, s.city_id
        FROM driver_route_stops rs
        JOIN stops s ON s.id = rs.stop_id
        WHERE rs.route_id IN ${sql(routeIds)}
        ORDER BY rs.route_id, rs.position
      `,
    );
    for (const row of rows) {
      const list = grouped.get(row.owner_id) ?? [];
      list.push({ id: row.stop_id, name: row.name, cityId: row.city_id });
      grouped.set(row.owner_id, list);
    }
  }
  return entries.map(({ trip, routeId, departureId }) => {
    const withDeparture = { ...trip, departureId };
    const itinerary = (departureId ? grouped.get(departureId) : null) ?? (routeId ? grouped.get(routeId) : null) ?? null;
    if (!itinerary || itinerary.length < 2) {
      return withDeparture;
    }
    const first = itinerary[0];
    const last = itinerary[itinerary.length - 1];
    if (!first || !last) {
      return withDeparture;
    }
    return {
      ...withDeparture,
      itinerary,
      fromStopName: first.name,
      toStopName: last.name,
    };
  });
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
    status: null,
    routeId: null,
    departureId: null,
  };
}

function storedLocationUrl(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const parsed = parseLiveLocationUrl(value);
  return parsed === "invalid" ? null : parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

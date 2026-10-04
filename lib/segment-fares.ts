import { knownStop, type Trip, type TripSegmentQuote } from "@/lib/catalog-shared";
import { query, transaction, type Tx } from "@/lib/db";
import { cachedRoadMeters, roadCacheKey } from "@/lib/osm";
import type { LatLng } from "@/lib/route-line";
import { distanceMeters } from "@/lib/phone-position";
import { placeById } from "@/lib/places";
import { shownStops } from "@/lib/route-stops";
import { resolveSearchEnd } from "@/lib/search";
import {
  parseFareOverride,
  segmentPriceRon,
  suggestFareRon,
  STRAIGHT_ROAD_FACTOR,
} from "@/lib/segment-fare-math";
import { occupancyOn, seatHoldsForTrip, seatsLeftOn, type SeatHold } from "@/lib/segment-seats";
import { PAID_STATUS, TEST_PAYMENT_LABEL } from "@/lib/test-payment";
import { legForListedTrip } from "@/lib/locality-match";
import { segmentStopIds, type SearchEnd } from "@/lib/trip-match";

export {
  FARE_MIN_RON,
  FARE_RANGE_ERROR,
  FARE_WHOLE_ERROR,
  STRAIGHT_ROAD_FACTOR,
  SUGGESTED_MIN_RON,
  parseFareOverride,
  segmentPriceRon,
  suggestFareRon,
} from "@/lib/segment-fare-math";

export type FareStopInput = {
  id: string;
  name: string;
  cityId?: string;
  latitude?: number | null;
  longitude?: number | null;
};

export type FareCell = {
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  suggestedRon: number;
  overrideRon: number | null;
  priceRon: number;
  locked: boolean;
};

export type PairQuote = {
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  priceRon: number;
  seatsLeft: number;
};

export type TripSegment = TripSegmentQuote;

type PricedStop = {
  id: string;
  name: string;
  cityId: string;
  pin: LatLng | null;
};

type OverrideRow = {
  departure_id: string;
  from_stop_id: string;
  to_stop_id: string;
  price_ron: number;
};

const STOP_ID = /^[a-z0-9-]{1,80}$/;
/** New departures are departure-<uuid>; ones migrated from Round 11 routes are dep-<route id>. Ownership is checked in SQL. */
const DEPARTURE_ID = /^[a-z0-9-]{1,80}$/;

/**
 * The fare every rider surface uses.
 * Null stops mean the whole trip, which is always the driver's full price.
 * Returns null when the pair is not on the itinerary.
 */
export async function fareFor(
  trip: Trip,
  fromStopId: string | null,
  toStopId: string | null,
): Promise<number | null> {
  const cells = await fareCellsForTrip(trip);
  return priceOnCells(cells, trip.priceRon, fromStopId, toStopId);
}

export async function fareCellsForTrip(trip: Trip): Promise<FareCell[]> {
  const listed = shownStops(trip);
  const [cells] = await fareCellsForGroups([
    {
      key: trip.id,
      departureId: trip.departureId,
      fullPriceRon: trip.priceRon,
      stops: listed,
    },
  ]);
  return cells ?? [];
}

/** Every ordered pair, with seats free on that pair. Capacity is the trip's seat count, not seats already sold. */
export async function pairQuotes(trip: Trip, capacity: number): Promise<PairQuote[]> {
  const [payments, boardings, cells] = await Promise.all([
    readPaidRows([trip.id]),
    readBoardingStops([trip.id]),
    fareCellsForTrip(trip),
  ]);
  const holds = seatHoldsForTrip(trip.id, trip.date, payments, boardings);
  const stopIds = shownStops(trip).map((stop) => stop.id);
  return cells.map((cell) => ({
    fromStopId: cell.fromStopId,
    toStopId: cell.toStopId,
    fromName: cell.fromName,
    toName: cell.toName,
    priceRon: cell.priceRon,
    seatsLeft: seatsLeftOn(capacity, stopIds, holds, cell.fromStopId, cell.toStopId) ?? 0,
  }));
}

/** Search rows: fare and free seats for the pair the rider asked for. The full-trip price stays on `priceRon`. */
export async function attachSearchQuotes(
  trips: readonly Trip[],
  from: SearchEnd,
  to: SearchEnd,
  legs?: ReadonlyMap<string, { fromStopId: string; toStopId: string }>,
): Promise<Trip[]> {
  if (trips.length === 0) {
    return [];
  }
  const groups = trips.map((trip) => ({
    key: trip.id,
    departureId: trip.departureId,
    fullPriceRon: trip.priceRon,
    stops: shownStops(trip),
  }));
  const [cellsByTrip, payments, boardings] = await Promise.all([
    fareCellsForGroups(groups),
    readPaidRows(trips.map((trip) => trip.id)),
    readBoardingStops(trips.map((trip) => trip.id)),
  ]);
  return trips.map((trip, index) => {
    const cells = cellsByTrip[index] ?? [];
    const stops = shownStops(trip);
    const matched = legs?.get(trip.id) ?? segmentStopIds(stops, from, to);
    const cell = matched ? cells.find((item) => item.fromStopId === matched.fromStopId && item.toStopId === matched.toStopId) : undefined;
    const stopIds = stops.map((stop) => stop.id);
    const holds = seatHoldsForTrip(trip.id, trip.date, payments, boardings);
    const fromStopId = matched?.fromStopId ?? stops[0]?.id ?? trip.fromStopId;
    const toStopId = matched?.toStopId ?? stops[stops.length - 1]?.id ?? trip.toStopId;
    const seats = seatsLeftOn(trip.seatsLeft, stopIds, holds, fromStopId, toStopId);
    const fromStop = stops.find((stop) => stop.id === fromStopId);
    const toStop = stops.find((stop) => stop.id === toStopId);
    const priceRon = cell?.priceRon ?? trip.priceRon;
    const segment: TripSegment = {
      fromStopId,
      toStopId,
      fromName: fromStop?.name ?? trip.fromStopName,
      toName: toStop?.name ?? trip.toStopName,
      fromToken: from.kind === "stop" && from.stopId ? from.stopId : from.cityId,
      toToken: to.kind === "stop" && to.stopId ? to.stopId : to.cityId,
      priceRon,
      seatsLeft: seats ?? 0,
    };
    return { ...trip, seatsLeft: segment.seatsLeft, segment };
  });
}

export type ResolvedSegment = {
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  note: string | null;
};

/** URL `from` / `to`, or the whole trip when the pair is missing or not on this itinerary. */
export async function resolveTripSegment(trip: Trip, fromRaw: string, toRaw: string): Promise<ResolvedSegment> {
  const stops = shownStops(trip);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const whole: ResolvedSegment = {
    fromStopId: first?.id ?? trip.fromStopId,
    toStopId: last?.id ?? trip.toStopId,
    fromName: first?.name ?? trip.fromStopName,
    toName: last?.name ?? trip.toStopName,
    note: null,
  };
  if (!fromRaw.trim() || !toRaw.trim() || stops.length < 2) {
    return whole;
  }
  const direct = directSegment(stops, fromRaw.trim(), toRaw.trim());
  if (direct) {
    return { ...direct, note: null };
  }
  const [fromEnd, toEnd] = await Promise.all([resolveSearchEnd(fromRaw), resolveSearchEnd(toRaw)]);
  if (!fromEnd || !toEnd) {
    return whole;
  }
  if (fromEnd.kind === "locality" || toEnd.kind === "locality") {
    const leg = await legForListedTrip(trip, fromEnd, toEnd);
    if (!leg) {
      return whole;
    }
    return {
      fromStopId: leg.fromStopId,
      toStopId: leg.toStopId,
      fromName: leg.fromName,
      toName: leg.toName,
      note: leg.note,
    };
  }
  const matched = segmentStopIds(stops, fromEnd, toEnd);
  if (!matched) {
    return whole;
  }
  const fromStop = stops.find((stop) => stop.id === matched.fromStopId);
  const toStop = stops.find((stop) => stop.id === matched.toStopId);
  if (!fromStop || !toStop) {
    return whole;
  }
  return {
    fromStopId: fromStop.id,
    toStopId: toStop.id,
    fromName: fromStop.name,
    toName: toStop.name,
    note: null,
  };
}

export async function fareCellsForGroups(
  groups: readonly {
    key: string;
    departureId: string | null;
    fullPriceRon: number;
    stops: readonly FareStopInput[];
  }[],
): Promise<FareCell[][]> {
  if (groups.length === 0) {
    return [];
  }
  const priced = await priceStops(groups.map((group) => group.stops));
  const departureIds = groups.flatMap((group) => (group.departureId ? [group.departureId] : []));
  const [overrides, meters] = await Promise.all([
    loadOverrides(departureIds),
    loadMeters(priced),
  ]);
  return groups.map((group, index) =>
    cellsFor(priced[index] ?? [], group.fullPriceRon, group.departureId, overrides, meters),
  );
}

/** Names and the current fare for each boarding. A missing drop-off rides to the end. */
export async function boardingFares(
  trip: Trip,
  boardings: readonly { id: string; tripId: string; date: string; stopId: string; toStopId: string | null }[],
): Promise<Map<string, { fromName: string; toName: string; priceRon: number }>> {
  const mine = boardings.filter((boarding) => boarding.tripId === trip.id && boarding.date === trip.date);
  const cells = await fareCellsForTrip(trip);
  const stops = shownStops(trip);
  const last = stops[stops.length - 1];
  const result = new Map<string, { fromName: string; toName: string; priceRon: number }>();
  for (const boarding of mine) {
    const from = stops.find((stop) => stop.id === boarding.stopId);
    const to = boarding.toStopId ? stops.find((stop) => stop.id === boarding.toStopId) : last;
    const price = priceOnCells(cells, trip.priceRon, boarding.stopId, boarding.toStopId ?? last?.id ?? null);
    result.set(boarding.id, {
      fromName: from?.name ?? "Urcare",
      toName: to?.name ?? last?.name ?? "Capăt",
      priceRon: price ?? trip.priceRon,
    });
  }
  return result;
}

export async function saveDepartureFareOverrides(input: {
  driverId: string;
  departureId: string;
  cells: readonly { fromStopId: string; toStopId: string; raw: string }[];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!DEPARTURE_ID.test(input.departureId)) {
    return { ok: false, error: "Plecarea nu există." };
  }
  return transaction(async (tx) => {
    const [owned] = await tx<{ price_ron: number }[]>`
      SELECT d.price_ron
      FROM driver_departures d
      JOIN driver_routes r ON r.id = d.route_id
      WHERE d.id = ${input.departureId} AND r.driver_id = ${input.driverId}
    `;
    if (!owned) {
      return { ok: false, error: "Plecarea nu există." };
    }
    const stopRows = await tx<{ stop_id: string }[]>`
      SELECT stop_id
      FROM driver_departure_stops
      WHERE departure_id = ${input.departureId}
      ORDER BY position
    `;
    const stopIds = stopRows.map((row) => row.stop_id);
    if (stopIds.length < 2) {
      return { ok: false, error: "Ruta nu are două opriri." };
    }
    const parsed: { fromStopId: string; toStopId: string; priceRon: number | null }[] = [];
    for (const cell of input.cells) {
      const fromIndex = stopIds.indexOf(cell.fromStopId);
      const toIndex = stopIds.indexOf(cell.toStopId);
      if (fromIndex < 0 || toIndex <= fromIndex) {
        return { ok: false, error: "Segmentul nu este pe rută." };
      }
      if (fromIndex === 0 && toIndex === stopIds.length - 1) {
        continue;
      }
      const fare = parseFareOverride(cell.raw, owned.price_ron);
      if (!fare.ok) {
        return fare;
      }
      parsed.push({ fromStopId: cell.fromStopId, toStopId: cell.toStopId, priceRon: fare.priceRon });
    }
    for (const cell of parsed) {
      if (cell.priceRon === null) {
        await tx`
          DELETE FROM departure_segment_fares
          WHERE departure_id = ${input.departureId}
            AND from_stop_id = ${cell.fromStopId}
            AND to_stop_id = ${cell.toStopId}
        `;
        continue;
      }
      await tx`
        INSERT INTO departure_segment_fares (
          departure_id, from_stop_id, to_stop_id, price_ron, updated_at
        ) VALUES (
          ${input.departureId}, ${cell.fromStopId}, ${cell.toStopId}, ${cell.priceRon}, now()
        )
        ON CONFLICT (departure_id, from_stop_id, to_stop_id)
        DO UPDATE SET price_ron = EXCLUDED.price_ron, updated_at = now()
      `;
    }
    return { ok: true };
  });
}

/** Store only the cells the driver typed. The first-to-last pair is the full price and is skipped. */
export async function insertDepartureFareOverrides(
  tx: Tx,
  departureId: string,
  stopIds: readonly string[],
  fullPriceRon: number,
  overrides: readonly { fromIndex: number; toIndex: number; priceRon: number }[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const last = stopIds.length - 1;
  for (const override of overrides) {
    if (
      !Number.isInteger(override.fromIndex) ||
      !Number.isInteger(override.toIndex) ||
      override.fromIndex < 0 ||
      override.toIndex <= override.fromIndex ||
      override.toIndex > last
    ) {
      return { ok: false, error: "Segmentul nu este pe rută." };
    }
    if (override.fromIndex === 0 && override.toIndex === last) {
      continue;
    }
    const fare = parseFareOverride(String(override.priceRon), fullPriceRon);
    if (!fare.ok || fare.priceRon === null) {
      return { ok: false, error: fare.ok ? "Prețul trebuie să fie un număr întreg de lei." : fare.error };
    }
    const fromStopId = stopIds[override.fromIndex];
    const toStopId = stopIds[override.toIndex];
    if (!fromStopId || !toStopId) {
      return { ok: false, error: "Segmentul nu este pe rută." };
    }
    await tx`
      INSERT INTO departure_segment_fares (
        departure_id, from_stop_id, to_stop_id, price_ron, updated_at
      ) VALUES (
        ${departureId}, ${fromStopId}, ${toStopId}, ${fare.priceRon}, now()
      )
      ON CONFLICT (departure_id, from_stop_id, to_stop_id)
      DO UPDATE SET price_ron = EXCLUDED.price_ron, updated_at = now()
    `;
  }
  return { ok: true };
}

/** Point overrides at the kept stop, or drop a cell that would collapse or duplicate. */
export async function repointSegmentFares(tx: Tx, sourceId: string, targetId: string): Promise<void> {
  await tx`
    DELETE FROM departure_segment_fares AS fare
    WHERE fare.from_stop_id = ${sourceId}
      AND (
        fare.to_stop_id = ${targetId}
        OR EXISTS (
          SELECT 1 FROM departure_segment_fares AS other
          WHERE other.departure_id = fare.departure_id
            AND other.from_stop_id = ${targetId}
            AND other.to_stop_id = fare.to_stop_id
        )
      )
  `;
  await tx`
    UPDATE departure_segment_fares
    SET from_stop_id = ${targetId}, updated_at = now()
    WHERE from_stop_id = ${sourceId}
  `;
  await tx`
    DELETE FROM departure_segment_fares AS fare
    WHERE fare.to_stop_id = ${sourceId}
      AND (
        fare.from_stop_id = ${targetId}
        OR EXISTS (
          SELECT 1 FROM departure_segment_fares AS other
          WHERE other.departure_id = fare.departure_id
            AND other.from_stop_id = fare.from_stop_id
            AND other.to_stop_id = ${targetId}
        )
      )
  `;
  await tx`
    UPDATE departure_segment_fares
    SET to_stop_id = ${targetId}, updated_at = now()
    WHERE to_stop_id = ${sourceId}
  `;
  await tx`
    UPDATE boardings SET to_stop_id = ${targetId} WHERE to_stop_id = ${sourceId}
  `;
  await tx`
    UPDATE boardings SET to_stop_id = NULL WHERE to_stop_id IS NOT NULL AND to_stop_id = stop_id
  `;
  await tx`
    UPDATE payments SET from_stop_id = ${targetId} WHERE from_stop_id = ${sourceId}
  `;
  await tx`
    UPDATE payments SET to_stop_id = ${targetId} WHERE to_stop_id = ${sourceId}
  `;
  await tx`
    UPDATE payments
    SET to_stop_id = NULL
    WHERE from_stop_id IS NOT NULL AND to_stop_id = from_stop_id
  `;
}

export function wholeTripSeats(trip: Trip, holds: readonly SeatHold[]): number {
  const stopIds = shownStops(trip).map((stop) => stop.id);
  const free = seatsLeftOn(trip.seatsLeft, stopIds, holds, null, null);
  if (free !== null) {
    return free;
  }
  const used = holds.reduce((sum, hold) => sum + hold.headcount, 0);
  return Math.max(0, trip.seatsLeft - used);
}

export function requestOccupancy(
  stopIds: readonly string[],
  holds: readonly SeatHold[],
  fromStopId: string | null,
  toStopId: string | null,
): number | null {
  return occupancyOn(stopIds, holds, fromStopId, toStopId);
}

function priceOnCells(
  cells: readonly FareCell[],
  fullPriceRon: number,
  fromStopId: string | null,
  toStopId: string | null,
): number | null {
  if (cells.length === 0) {
    return fromStopId || toStopId ? null : fullPriceRon;
  }
  const first = cells[0];
  const last = cells[cells.length - 1];
  if (!first || !last) {
    return fullPriceRon;
  }
  // Cells are not ordered as a list of stops. Find the locked whole-trip cell.
  const whole = cells.find((cell) => cell.locked);
  const fromId = fromStopId ?? whole?.fromStopId ?? null;
  const toId = toStopId ?? whole?.toStopId ?? null;
  if (!fromId || !toId) {
    return fullPriceRon;
  }
  if (!fromStopId && !toStopId) {
    return fullPriceRon;
  }
  const cell = cells.find((item) => item.fromStopId === fromId && item.toStopId === toId);
  return cell ? cell.priceRon : null;
}

function cellsFor(
  stops: readonly PricedStop[],
  fullPriceRon: number,
  departureId: string | null,
  overrides: ReadonlyMap<string, number>,
  meters: ReadonlyMap<string, number>,
): FareCell[] {
  if (stops.length < 2 || !Number.isInteger(fullPriceRon)) {
    return [];
  }
  const last = stops.length - 1;
  const wholeMeters = roadMeters(stops[0] ?? null, stops[last] ?? null, meters);
  const cells: FareCell[] = [];
  for (let fromIndex = 0; fromIndex < last; fromIndex += 1) {
    for (let toIndex = fromIndex + 1; toIndex < stops.length; toIndex += 1) {
      const from = stops[fromIndex];
      const to = stops[toIndex];
      if (!from || !to) {
        continue;
      }
      const locked = fromIndex === 0 && toIndex === last;
      const suggestedRon = suggestFareRon(
        fullPriceRon,
        roadMeters(from, to, meters),
        wholeMeters,
        locked,
      );
      const stored = departureId ? overrides.get(overrideKey(departureId, from.id, to.id)) : undefined;
      const overrideRon =
        stored === undefined || !Number.isInteger(stored) || stored < 1 ? null : Math.min(fullPriceRon, stored);
      cells.push({
        fromStopId: from.id,
        toStopId: to.id,
        fromName: from.name,
        toName: to.name,
        suggestedRon,
        overrideRon,
        priceRon: segmentPriceRon(fullPriceRon, suggestedRon, overrideRon, locked),
        locked,
      });
    }
  }
  return cells;
}

function roadMeters(from: PricedStop | null, to: PricedStop | null, cached: ReadonlyMap<string, number>): number {
  if (!from?.pin || !to?.pin) {
    return 0;
  }
  const hit = cached.get(roadCacheKey(from.pin, to.pin));
  if (hit !== undefined && hit > 0) {
    return hit;
  }
  return distanceMeters(from.pin, to.pin) * STRAIGHT_ROAD_FACTOR;
}

async function priceStops(groups: readonly (readonly FareStopInput[])[]): Promise<PricedStop[][]> {
  const missing: string[] = [];
  for (const group of groups) {
    for (const stop of group) {
      if (stop.latitude != null && stop.longitude != null) {
        continue;
      }
      if (!knownStop(stop.id) && !missing.includes(stop.id)) {
        missing.push(stop.id);
      }
    }
  }
  const stored = await loadStoredPins(missing);
  return groups.map((group) => group.map((stop) => toPricedStop(stop, stored)));
}

function toPricedStop(
  stop: FareStopInput,
  stored: ReadonlyMap<string, { cityId: string; latitude: number | null; longitude: number | null }>,
): PricedStop {
  const cityId = stop.cityId || stored.get(stop.id)?.cityId || "";
  if (stop.latitude != null && stop.longitude != null) {
    return { id: stop.id, name: stop.name, cityId, pin: { latitude: stop.latitude, longitude: stop.longitude } };
  }
  const known = knownStop(stop.id);
  if (known) {
    return { id: stop.id, name: stop.name, cityId: cityId || known.cityId, pin: { latitude: known.latitude, longitude: known.longitude } };
  }
  const row = stored.get(stop.id);
  if (row?.latitude != null && row.longitude != null) {
    return { id: stop.id, name: stop.name, cityId: cityId || row.cityId, pin: { latitude: row.latitude, longitude: row.longitude } };
  }
  const place = cityId ? placeById(cityId) : undefined;
  return {
    id: stop.id,
    name: stop.name,
    cityId,
    pin: place ? { latitude: place.latitude, longitude: place.longitude } : null,
  };
}

async function loadStoredPins(
  ids: readonly string[],
): Promise<Map<string, { cityId: string; latitude: number | null; longitude: number | null }>> {
  const map = new Map<string, { cityId: string; latitude: number | null; longitude: number | null }>();
  if (ids.length === 0) {
    return map;
  }
  const rows = await query(
    (sql) => sql<{ id: string; city_id: string; latitude: number | null; longitude: number | null }[]>`
      SELECT id, city_id, latitude, longitude
      FROM stops
      WHERE id IN ${sql([...ids])}
    `,
  );
  for (const row of rows) {
    map.set(row.id, { cityId: row.city_id, latitude: row.latitude, longitude: row.longitude });
  }
  return map;
}

async function loadOverrides(departureIds: readonly string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (departureIds.length === 0) {
    return map;
  }
  const rows = await query(
    (sql) => sql<OverrideRow[]>`
      SELECT departure_id, from_stop_id, to_stop_id, price_ron
      FROM departure_segment_fares
      WHERE departure_id IN ${sql([...departureIds])}
    `,
  );
  for (const row of rows) {
    if (!Number.isInteger(row.price_ron)) {
      continue;
    }
    map.set(overrideKey(row.departure_id, row.from_stop_id, row.to_stop_id), row.price_ron);
  }
  return map;
}

async function loadMeters(groups: readonly (readonly PricedStop[])[]): Promise<Map<string, number>> {
  const pairs: { start: LatLng; end: LatLng }[] = [];
  const seen = new Set<string>();
  for (const stops of groups) {
    for (let fromIndex = 0; fromIndex < stops.length; fromIndex += 1) {
      for (let toIndex = fromIndex + 1; toIndex < stops.length; toIndex += 1) {
        const from = stops[fromIndex];
        const to = stops[toIndex];
        if (!from?.pin || !to?.pin) {
          continue;
        }
        const key = roadCacheKey(from.pin, to.pin);
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        pairs.push({ start: from.pin, end: to.pin });
      }
    }
  }
  return cachedRoadMeters(pairs);
}

function overrideKey(departureId: string, fromStopId: string, toStopId: string): string {
  return `${departureId}|${fromStopId}|${toStopId}`;
}

function directSegment(
  stops: readonly { id: string; name: string }[],
  fromRaw: string,
  toRaw: string,
): { fromStopId: string; toStopId: string; fromName: string; toName: string } | null {
  if (!STOP_ID.test(fromRaw) || !STOP_ID.test(toRaw)) {
    return null;
  }
  const fromIndex = stops.findIndex((stop) => stop.id === fromRaw);
  if (fromIndex < 0) {
    return null;
  }
  for (let index = fromIndex + 1; index < stops.length; index += 1) {
    const stop = stops[index];
    if (stop?.id === toRaw) {
      const from = stops[fromIndex];
      if (!from) {
        return null;
      }
      return { fromStopId: from.id, toStopId: stop.id, fromName: from.name, toName: stop.name };
    }
  }
  return null;
}

async function readPaidRows(tripIds: readonly string[]): Promise<
  {
    tripId: string;
    date: string;
    status: string;
    label: string;
    subject: string;
    subjectId: string;
    headcount: number;
    fromStopId: string | null;
    toStopId: string | null;
  }[]
> {
  if (tripIds.length === 0) {
    return [];
  }
  const rows = await query(
    (sql) => sql<
      {
        trip_id: string;
        trip_date: string;
        status: string;
        label: string;
        subject: string;
        subject_id: string;
        headcount: number;
        from_stop_id: string | null;
        to_stop_id: string | null;
      }[]
    >`
      SELECT
        trip_id, trip_date, status, label, subject, subject_id, headcount, from_stop_id, to_stop_id
      FROM payments
      WHERE trip_id IN ${sql([...tripIds])}
        AND status = ${PAID_STATUS}
        AND label = ${TEST_PAYMENT_LABEL}
    `,
  );
  return rows.map((row) => ({
    tripId: row.trip_id,
    date: row.trip_date,
    status: row.status,
    label: row.label,
    subject: row.subject,
    subjectId: row.subject_id,
    headcount: row.headcount,
    fromStopId: row.from_stop_id,
    toStopId: row.to_stop_id,
  }));
}

async function readBoardingStops(
  tripIds: readonly string[],
): Promise<{ id: string; stopId: string; toStopId: string | null }[]> {
  if (tripIds.length === 0) {
    return [];
  }
  const rows = await query(
    (sql) => sql<{ id: string; stop_id: string; to_stop_id: string | null }[]>`
      SELECT id, stop_id, to_stop_id
      FROM boardings
      WHERE trip_id IN ${sql([...tripIds])}
    `,
  );
  return rows.map((row) => ({ id: row.id, stopId: row.stop_id, toStopId: row.to_stop_id }));
}

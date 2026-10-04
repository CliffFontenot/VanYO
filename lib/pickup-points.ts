import { createHash, randomBytes } from "node:crypto";
import { query, transaction, type Sql, type Tx } from "@/lib/db";
import { isDriverId } from "@/lib/drive-pin";
import { formatDateTimeRo } from "@/lib/format";
import { formatWeekdays } from "@/lib/onboarding";
import { fareCellsForGroups, repointSegmentFares, type FareCell } from "@/lib/segment-fares";
import { distanceMeters, isLatitude, isLongitude, roundCoordinate } from "@/lib/phone-position";
import { scheduleRiderServed } from "@/lib/push";
import { isCityId, placeById, type CityId } from "@/lib/places";
import { locateOnPath, type LatLng } from "@/lib/route-line";
import { cleanPickupName, findSamePickup, normalizeStopName, type NamedPin } from "@/lib/stop-name";
import { OUTSIDE_ROMANIA_ERROR, pinPlace } from "@/lib/stop-place";

export const PICKUP_ROUTE_METERS = 3_000;
export const MERGE_METERS = 500;
const DRIVER_DAY_LIMIT = 10;
const IP_DAY_LIMIT = 20;
const CANDIDATE_LIMIT = 5;
const SALT_NAME = "pickup-ip-salt";
const STOP_ID = /^[a-z0-9-]{1,80}$/;
const DEPARTURE_ID = /^[a-z0-9-]{1,80}$/;

export const PICKUP_NAME_ERROR =
  "Numele trebuie să aibă între 3 și 60 de caractere: litere, cifre, spații și . , - ' / ( ).";
export const PICKUP_FAR_ERROR =
  "Pinul e prea departe de rută. Alege un loc la cel mult 3 km de drum sau de o oprire.";
export const PICKUP_NEED_ROUTE_ERROR = "Alege mai întâi opririle rutei, ca să punem punctul pe drum.";
export const PICKUP_DRIVER_LIMIT_ERROR = "Poți adăuga cel mult 10 puncte de îmbarcare pe zi.";
export const PICKUP_IP_LIMIT_ERROR = "S-au adăugat prea multe puncte de pe rețeaua asta azi. Încearcă mâine.";
export const PICKUP_ON_ROUTE_ERROR = "Oprirea este deja în rută.";
export const PICKUP_GAP_ERROR = "Alege un loc între două opriri.";
export const PICKUP_ENDS_ERROR = "Prima și ultima oprire rămân pe rută.";
export const PICKUP_REMOVE_ERROR = "Poți scoate doar un punct de îmbarcare adăugat de tine.";

export type PickupStop = {
  id: string;
  name: string;
  cityId: CityId;
  latitude: number | null;
  longitude: number | null;
  pending: boolean;
};

export type PickupPreview =
  | { ok: true; stop: { kind: "existing"; id: string; name: string; pending: boolean } | { kind: "new"; name: string; latitude: number; longitude: number } }
  | { ok: false; error: string };

type PinRow = {
  id: string;
  city_id: string;
  name: string;
  name_key: string | null;
  latitude: number | null;
  longitude: number | null;
  review_status: string | null;
  created_by_driver_id: string | null;
};

type SqlTag = Sql | Tx;

type SaltScope = typeof globalThis & { __drumBunPickupSalt?: Promise<string> };

export type RouteStopView = {
  id: string;
  name: string;
  position: number;
  latitude: number | null;
  longitude: number | null;
  removable: boolean;
  pending: boolean;
};

export type RouteDepartureView = {
  id: string;
  weekdaysLabel: string;
  departsAt: string;
  priceRon: number;
  stops: RouteStopView[];
  fares: FareCell[];
};

export type RouteDirectionView = {
  id: string;
  directionLabel: string;
  statusLabel: string;
  departures: RouteDepartureView[];
};

export type DriverRouteEditor = {
  driverId: string;
  driverName: string;
  directions: RouteDirectionView[];
};

export type MergeCandidate = {
  id: string;
  name: string;
  placeName: string;
  distanceMeters: number;
};

export type PendingPickup = {
  id: string;
  name: string;
  placeName: string;
  latitude: number;
  longitude: number;
  mapUrl: string;
  driverName: string;
  departureCount: number;
  createdLabel: string;
  candidates: MergeCandidate[];
};

/** A pin within 3 km of the route line, or of any stop on it. */
export function pinNearRoute(pin: LatLng, route: readonly LatLng[]): boolean {
  if (route.length === 0) {
    return false;
  }
  for (const stop of route) {
    if (distanceMeters(pin, stop) <= PICKUP_ROUTE_METERS) {
      return true;
    }
  }
  return route.length >= 2 && locateOnPath(pin, route).distance <= PICKUP_ROUTE_METERS;
}

export function osmPinLink(latitude: number, longitude: number): string {
  const lat = roundCoordinate(latitude).toFixed(6);
  const lng = roundCoordinate(longitude).toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`;
}

export function pickupCountLabel(count: number): string {
  if (count === 1) {
    return "1 punct de îmbarcare în verificare";
  }
  return `${count} puncte de îmbarcare în verificare`;
}

/** True when other drivers and the public station lists may show the stop. */
export function stopIsPublic(reviewStatus: string | null): boolean {
  return reviewStatus === null || reviewStatus === "approved";
}

export async function previewPickup(input: {
  driverId: string;
  ip: string;
  name: string;
  latitude: number;
  longitude: number;
  route: readonly LatLng[];
}): Promise<PickupPreview> {
  if (!isDriverId(input.driverId)) {
    return { ok: false, error: "Verifică numărul de telefon ca să continui." };
  }
  const shaped = shapePickup(input.name, input.latitude, input.longitude, input.route);
  if (!shaped.ok) {
    return shaped;
  }
  const ipHash = await pickupIpHash(input.ip);
  return query(async (sql) => {
    const pins = await loadPins(sql);
    const same = findSamePickup(pins.map(toNamed), {
      nameKey: normalizeStopName(shaped.name),
      latitude: shaped.latitude,
      longitude: shaped.longitude,
    });
    if (same) {
      const row = pins.find((pin) => pin.id === same.id);
      return {
        ok: true as const,
        stop: {
          kind: "existing" as const,
          id: same.id,
          name: same.name,
          pending: row?.review_status === "pending" && row.created_by_driver_id === input.driverId,
        },
      };
    }
    const placed = pinPlace(shaped.latitude, shaped.longitude);
    if (!placed.ok) {
      return { ok: false as const, error: placed.error };
    }
    const limited = await quotaError(sql, input.driverId, ipHash);
    if (limited) {
      return { ok: false as const, error: limited };
    }
    return {
      ok: true as const,
      stop: {
        kind: "new" as const,
        name: shaped.name,
        latitude: shaped.latitude,
        longitude: shaped.longitude,
      },
    };
  });
}

/**
 * Reuse a stop within 40 m with the same name, or insert a pending pickup.
 * `known` is updated when a row is inserted, so the rest of the same save can reuse it.
 */
export async function commitPickup(
  tx: Tx,
  input: {
    driverId: string;
    ipHash: string;
    name: string;
    latitude: number;
    longitude: number;
    route: readonly LatLng[];
    known: NamedPin[];
  },
): Promise<{ ok: true; stop: PickupStop } | { ok: false; error: string }> {
  const shaped = shapePickup(input.name, input.latitude, input.longitude, input.route);
  if (!shaped.ok) {
    return shaped;
  }
  const same = findSamePickup(input.known, {
    nameKey: normalizeStopName(shaped.name),
    latitude: shaped.latitude,
    longitude: shaped.longitude,
  });
  if (same) {
    const [row] = await tx<PinRow[]>`
      SELECT id, city_id, name, name_key, latitude, longitude, review_status, created_by_driver_id
      FROM stops
      WHERE id = ${same.id}
    `;
    if (!row || !isCityId(row.city_id)) {
      return { ok: false, error: "O oprire aleasă nu mai există." };
    }
    return {
      ok: true,
      stop: {
        id: row.id,
        name: row.name,
        cityId: row.city_id,
        latitude: row.latitude,
        longitude: row.longitude,
        pending: row.review_status === "pending" && row.created_by_driver_id === input.driverId,
      },
    };
  }
  const placed = pinPlace(shaped.latitude, shaped.longitude);
  if (!placed.ok) {
    return { ok: false, error: placed.error };
  }
  const limited = await quotaError(tx, input.driverId, input.ipHash);
  if (limited) {
    return { ok: false, error: limited };
  }
  const id = `stop-${crypto.randomUUID()}`;
  const nameKey = normalizeStopName(shaped.name);
  await tx`
    INSERT INTO stops (
      id, city_id, name, label, latitude, longitude, name_key,
      review_status, created_by_driver_id, created_at, created_ip_hash
    ) VALUES (
      ${id}, ${placed.cityId}, ${shaped.name}, ${"OPERATOR"}, ${shaped.latitude}, ${shaped.longitude},
      ${nameKey}, ${"pending"}, ${input.driverId}, now(), ${input.ipHash}
    )
  `;
  input.known.push({
    id,
    name: shaped.name,
    nameKey,
    latitude: shaped.latitude,
    longitude: shaped.longitude,
  });
  return {
    ok: true,
    stop: {
      id,
      name: shaped.name,
      cityId: placed.cityId,
      latitude: shaped.latitude,
      longitude: shaped.longitude,
      pending: true,
    },
  };
}

export async function pickupIpHash(ip: string): Promise<string> {
  return hashIp(await pickupSalt(), ip);
}

export async function driverPendingStopIds(driverId: string | null, stopIds: readonly string[]): Promise<Set<string>> {
  if (!driverId || !isDriverId(driverId) || stopIds.length === 0) {
    return new Set();
  }
  const rows = await query(
    (sql) => sql<{ id: string }[]>`
      SELECT id
      FROM stops
      WHERE id IN ${sql([...stopIds])}
        AND review_status = 'pending'
        AND created_by_driver_id = ${driverId}
    `,
  );
  return new Set(rows.map((row) => row.id));
}

export async function readDriverRouteEditor(driverId: string): Promise<DriverRouteEditor | null> {
  if (!isDriverId(driverId)) {
    return null;
  }
  const [driver] = await query(
    (sql) => sql<{ id: string; name: string | null; phone: string }[]>`
      SELECT id, name, phone FROM drivers WHERE id = ${driverId}
    `,
  );
  if (!driver) {
    return null;
  }
  const routes = await query(
    (sql) => sql<
      {
        route_id: string;
        direction: string;
        status: string;
        departure_id: string | null;
        weekdays: string | null;
        departs_at: string | null;
        price_ron: number | null;
        departure_position: number | null;
      }[]
    >`
      SELECT
        r.id AS route_id,
        r.direction,
        r.status,
        dep.id AS departure_id,
        dep.weekdays,
        dep.departs_at,
        dep.price_ron,
        dep.position AS departure_position
      FROM driver_routes r
      LEFT JOIN driver_departures dep ON dep.route_id = r.id
      WHERE r.driver_id = ${driverId}
      ORDER BY r.direction, dep.position, dep.departs_at
    `,
  );
  const departureIds = routes.flatMap((route) => (route.departure_id ? [route.departure_id] : []));
  const stopRows =
    departureIds.length === 0
      ? []
      : await query(
          (sql) => sql<
            {
              departure_id: string;
              position: number;
              id: string;
              name: string;
              latitude: number | null;
              longitude: number | null;
              review_status: string | null;
              created_by_driver_id: string | null;
            }[]
          >`
            SELECT
              ds.departure_id,
              ds.position,
              s.id,
              s.name,
              s.latitude,
              s.longitude,
              s.review_status,
              s.created_by_driver_id
            FROM driver_departure_stops ds
            JOIN stops s ON s.id = ds.stop_id
            WHERE ds.departure_id IN ${sql(departureIds)}
            ORDER BY ds.departure_id, ds.position
          `,
        );
  const byDeparture = new Map<string, RouteStopView[]>();
  for (const row of stopRows) {
    const list = byDeparture.get(row.departure_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      position: row.position,
      latitude: row.latitude,
      longitude: row.longitude,
      removable: false,
      pending: row.review_status === "pending" && row.created_by_driver_id === driverId,
    });
    byDeparture.set(row.departure_id, list);
  }
  for (const [departureId, stops] of byDeparture) {
    const created = new Map(
      stopRows
        .filter((row) => row.departure_id === departureId)
        .map((row) => [row.position, row.created_by_driver_id]),
    );
    byDeparture.set(
      departureId,
      stops.map((stop, index) => ({
        ...stop,
        removable: index > 0 && index < stops.length - 1 && created.get(stop.position) === driverId,
      })),
    );
  }
  const directions: RouteDirectionView[] = [];
  const seen = new Map<string, RouteDirectionView>();
  for (const route of routes) {
    let direction = seen.get(route.route_id);
    if (!direction) {
      direction = {
        id: route.route_id,
        directionLabel: route.direction === "return" ? "Întors" : "Dus",
        statusLabel: statusLabel(route.status),
        departures: [],
      };
      seen.set(route.route_id, direction);
      directions.push(direction);
    }
    if (!route.departure_id || !route.weekdays || !route.departs_at || route.price_ron === null) {
      continue;
    }
    const days = route.weekdays
      .split(",")
      .map((day) => Number(day))
      .filter((day) => Number.isInteger(day));
    direction.departures.push({
      id: route.departure_id,
      weekdaysLabel: formatWeekdays(days),
      departsAt: route.departs_at,
      priceRon: route.price_ron,
      stops: byDeparture.get(route.departure_id) ?? [],
      fares: [],
    });
  }
  directions.sort((left, right) => directionRank(left.directionLabel) - directionRank(right.directionLabel));
  const groups = directions.flatMap((direction) =>
    direction.departures.map((departure) => ({
      key: departure.id,
      departureId: departure.id,
      fullPriceRon: departure.priceRon,
      stops: departure.stops.map((stop) => ({
        id: stop.id,
        name: stop.name,
        latitude: stop.latitude,
        longitude: stop.longitude,
      })),
    })),
  );
  const fareGroups = await fareCellsForGroups(groups);
  groups.forEach((group, index) => {
    for (const direction of directions) {
      const departure = direction.departures.find((item) => item.id === group.key);
      if (departure) {
        departure.fares = fareGroups[index] ?? [];
      }
    }
  });
  return {
    driverId,
    driverName: driver.name ?? driver.phone,
    directions,
  };
}

export async function addPickupToDeparture(input: {
  driverId: string;
  departureId: string;
  afterPosition: number;
  name: string;
  latitude: number;
  longitude: number;
  ip: string;
}): Promise<{ ok: true; tripIds: string[] } | { ok: false; error: string }> {
  if (!isDriverId(input.driverId) || !DEPARTURE_ID.test(input.departureId)) {
    return { ok: false, error: "Plecarea nu există." };
  }
  if (!Number.isInteger(input.afterPosition) || input.afterPosition < 0) {
    return { ok: false, error: PICKUP_GAP_ERROR };
  }
  const ipHash = await pickupIpHash(input.ip);
  let failure: string | null = null;
  try {
    const saved = await transaction(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-departure-stops:${input.departureId}`}))`;
      const owned = await departureOwned(tx, input.departureId, input.driverId);
      if (!owned) {
        return { ok: false as const, error: "Plecarea nu există." };
      }
      const stops = await departureStopRows(tx, input.departureId);
      if (input.afterPosition >= stops.length - 1) {
        return { ok: false as const, error: PICKUP_GAP_ERROR };
      }
      const route = stops.flatMap((stop) =>
        stop.latitude === null || stop.longitude === null
          ? []
          : [{ latitude: stop.latitude, longitude: stop.longitude }],
      );
      const known = (await loadPins(tx)).map(toNamed);
      const placed = await commitPickup(tx, {
        driverId: input.driverId,
        ipHash,
        name: input.name,
        latitude: input.latitude,
        longitude: input.longitude,
        route,
        known,
      });
      if (!placed.ok) {
        failure = placed.error;
        throw new Error(PICKUP_ROLLBACK);
      }
      if (stops.some((stop) => stop.id === placed.stop.id)) {
        failure = PICKUP_ON_ROUTE_ERROR;
        throw new Error(PICKUP_ROLLBACK);
      }
      const ids = stops.map((stop) => stop.id);
      ids.splice(input.afterPosition + 1, 0, placed.stop.id);
      await writeDepartureStops(tx, input.departureId, ids);
      const [status] = await tx<{ review_status: string | null }[]>`
        SELECT review_status FROM stops WHERE id = ${placed.stop.id}
      `;
      const notify =
        (status?.review_status === null || status?.review_status === "approved") &&
        placed.stop.latitude !== null &&
        placed.stop.longitude !== null
          ? { latitude: placed.stop.latitude, longitude: placed.stop.longitude }
          : null;
      return { ok: true as const, tripIds: await tripIdsForDepartures(tx, [input.departureId]), notify };
    });
    if (!saved.ok) {
      return saved;
    }
    if (saved.notify) {
      scheduleRiderServed([saved.notify]);
    }
    return { ok: true as const, tripIds: saved.tripIds };
  } catch (error) {
    if (failure) {
      return { ok: false, error: failure };
    }
    throw error;
  }
}

export async function removePickupFromDeparture(input: {
  driverId: string;
  departureId: string;
  position: number;
}): Promise<{ ok: true; tripIds: string[] } | { ok: false; error: string }> {
  if (!isDriverId(input.driverId) || !DEPARTURE_ID.test(input.departureId)) {
    return { ok: false, error: "Plecarea nu există." };
  }
  if (!Number.isInteger(input.position) || input.position < 0) {
    return { ok: false, error: PICKUP_REMOVE_ERROR };
  }
  return transaction(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-departure-stops:${input.departureId}`}))`;
    const owned = await departureOwned(tx, input.departureId, input.driverId);
    if (!owned) {
      return { ok: false, error: "Plecarea nu există." };
    }
    const stops = await departureStopRows(tx, input.departureId);
    const target = stops[input.position];
    if (!target) {
      return { ok: false, error: PICKUP_REMOVE_ERROR };
    }
    if (input.position === 0 || input.position === stops.length - 1) {
      return { ok: false, error: PICKUP_ENDS_ERROR };
    }
    if (target.created_by_driver_id !== input.driverId) {
      return { ok: false, error: PICKUP_REMOVE_ERROR };
    }
    const ids = stops.filter((_, index) => index !== input.position).map((stop) => stop.id);
    await writeDepartureStops(tx, input.departureId, ids);
    return { ok: true, tripIds: await tripIdsForDepartures(tx, [input.departureId]) };
  });
}

export async function listPendingPickups(): Promise<PendingPickup[]> {
  const rows = await query(
    (sql) => sql<
      {
        id: string;
        name: string;
        city_id: string;
        latitude: number | null;
        longitude: number | null;
        driver_name: string | null;
        driver_phone: string | null;
        created_at: Date | string | null;
        departure_count: number;
      }[]
    >`
      SELECT
        s.id,
        s.name,
        s.city_id,
        s.latitude,
        s.longitude,
        d.name AS driver_name,
        d.phone AS driver_phone,
        s.created_at,
        (
          SELECT count(DISTINCT ds.departure_id)::int
          FROM driver_departure_stops ds
          WHERE ds.stop_id = s.id
        ) AS departure_count
      FROM stops s
      LEFT JOIN drivers d ON d.id = s.created_by_driver_id
      WHERE s.review_status = 'pending'
      ORDER BY s.created_at DESC NULLS LAST, s.id DESC
    `,
  );
  const catalog = await query(
    (sql) => sql<{ id: string; name: string; city_id: string; latitude: number; longitude: number }[]>`
      SELECT id, name, city_id, latitude, longitude
      FROM stops
      WHERE latitude IS NOT NULL
        AND longitude IS NOT NULL
        AND (review_status IS NULL OR review_status = 'approved')
    `,
  );
  return rows.flatMap((row) => {
    if (row.latitude === null || row.longitude === null) {
      return [];
    }
    const pin = { latitude: row.latitude, longitude: row.longitude };
    const candidates = catalog
      .filter((stop) => stop.id !== row.id)
      .map((stop) => ({
        id: stop.id,
        name: stop.name,
        placeName: placeLabel(stop.city_id),
        distanceMeters: distanceMeters(pin, { latitude: stop.latitude, longitude: stop.longitude }),
      }))
      .filter((stop) => stop.distanceMeters <= MERGE_METERS)
      .sort((left, right) => left.distanceMeters - right.distanceMeters)
      .slice(0, CANDIDATE_LIMIT)
      .map((stop) => ({ ...stop, distanceMeters: Math.round(stop.distanceMeters) }));
    return [
      {
        id: row.id,
        name: row.name,
        placeName: placeLabel(row.city_id),
        latitude: row.latitude,
        longitude: row.longitude,
        mapUrl: osmPinLink(row.latitude, row.longitude),
        driverName: row.driver_name ?? row.driver_phone ?? "Șofer",
        departureCount: row.departure_count,
        createdLabel: formatDateTimeRo(instant(row.created_at)),
        candidates,
      },
    ];
  });
}

export async function approvePickup(
  stopId: string,
  correctedName: string | null,
): Promise<{ ok: true; tripIds: string[] } | { ok: false; error: string }> {
  if (!STOP_ID.test(stopId)) {
    return { ok: false, error: "Punctul nu există." };
  }
  const name = correctedName === null || correctedName.trim().length === 0 ? null : cleanPickupName(correctedName);
  if (correctedName !== null && correctedName.trim().length > 0 && !name) {
    return { ok: false, error: PICKUP_NAME_ERROR };
  }
  const saved = await transaction(async (tx) => {
    const [row] = await tx<{ id: string; latitude: number | null; longitude: number | null }[]>`
      SELECT id, latitude, longitude FROM stops WHERE id = ${stopId} AND review_status = 'pending' FOR UPDATE
    `;
    if (!row) {
      return { ok: false as const, error: "Punctul a fost deja decis." };
    }
    if (name) {
      await tx`
        UPDATE stops
        SET name = ${name}, name_key = ${normalizeStopName(name)}, review_status = ${"approved"}, reviewed_at = now()
        WHERE id = ${stopId}
      `;
    } else {
      await tx`
        UPDATE stops
        SET review_status = ${"approved"}, reviewed_at = now()
        WHERE id = ${stopId}
      `;
    }
    const pin =
      row.latitude !== null && row.longitude !== null
        ? { latitude: row.latitude, longitude: row.longitude }
        : null;
    return { ok: true as const, tripIds: await tripIdsForStop(tx, stopId), pin };
  });
  if (saved.ok && saved.pin) {
    scheduleRiderServed([saved.pin]);
  }
  return saved.ok ? { ok: true as const, tripIds: saved.tripIds } : saved;
}

export async function rejectPickup(stopId: string): Promise<{ ok: true; tripIds: string[] } | { ok: false; error: string }> {
  if (!STOP_ID.test(stopId)) {
    return { ok: false, error: "Punctul nu există." };
  }
  return transaction(async (tx) => {
    const updated = await tx<{ id: string }[]>`
      UPDATE stops
      SET review_status = ${"rejected"}, reviewed_at = now()
      WHERE id = ${stopId} AND review_status = 'pending'
      RETURNING id
    `;
    if (updated.length === 0) {
      return { ok: false, error: "Punctul a fost deja decis." };
    }
    return { ok: true, tripIds: await tripIdsForStop(tx, stopId) };
  });
}

export async function mergePickup(
  sourceId: string,
  targetId: string,
): Promise<{ ok: true; tripIds: string[] } | { ok: false; error: string }> {
  if (!STOP_ID.test(sourceId) || !STOP_ID.test(targetId)) {
    return { ok: false, error: "Punctul nu există." };
  }
  if (sourceId === targetId) {
    return { ok: false, error: "Nu poți uni un punct cu el însuși." };
  }
  const saved = await transaction(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-pickup-merge:${sourceId}`}))`;
    const [source] = await tx<PinRow[]>`
      SELECT id, city_id, name, name_key, latitude, longitude, review_status, created_by_driver_id
      FROM stops
      WHERE id = ${sourceId}
      FOR UPDATE
    `;
    const [target] = await tx<PinRow[]>`
      SELECT id, city_id, name, name_key, latitude, longitude, review_status, created_by_driver_id
      FROM stops
      WHERE id = ${targetId}
      FOR UPDATE
    `;
    if (!source || source.review_status !== "pending") {
      return { ok: false as const, error: "Punctul a fost deja decis." };
    }
    if (!target || !stopIsPublic(target.review_status)) {
      return { ok: false as const, error: "Alege un punct aprobat." };
    }
    if (
      source.latitude === null ||
      source.longitude === null ||
      target.latitude === null ||
      target.longitude === null
    ) {
      return { ok: false as const, error: "Alege un punct la cel mult 500 m." };
    }
    const distance = distanceMeters(
      { latitude: source.latitude, longitude: source.longitude },
      { latitude: target.latitude, longitude: target.longitude },
    );
    if (distance > MERGE_METERS) {
      return { ok: false as const, error: "Alege un punct la cel mult 500 m." };
    }
    const [endpoint] = await tx<{ id: string }[]>`
      SELECT id FROM trips
      WHERE from_stop_id = ${sourceId} OR to_stop_id = ${sourceId}
      LIMIT 1
    `;
    if (endpoint) {
      return { ok: false as const, error: "Punctul este capăt de rută și nu poate fi unit." };
    }
    const tripIds = await tripIdsForStop(tx, sourceId);
    const departureRows = await tx<{ departure_id: string; position: number; stop_id: string }[]>`
      SELECT departure_id, position, stop_id
      FROM driver_departure_stops
      WHERE departure_id IN (
        SELECT departure_id FROM driver_departure_stops WHERE stop_id = ${sourceId}
      )
      ORDER BY departure_id, position
    `;
    const routeRows = await tx<{ route_id: string; position: number; stop_id: string }[]>`
      SELECT route_id, position, stop_id
      FROM driver_route_stops
      WHERE route_id IN (
        SELECT route_id FROM driver_route_stops WHERE stop_id = ${sourceId}
      )
      ORDER BY route_id, position
    `;
    const departures = rewriteGroups(departureRows, "departure_id", sourceId, targetId);
    const routes = rewriteGroups(routeRows, "route_id", sourceId, targetId);
    if (departures.some((group) => group.stopIds.length < 2) || routes.some((group) => group.stopIds.length < 2)) {
      return { ok: false as const, error: "Unirea ar lăsa ruta fără două opriri." };
    }
    for (const group of departures) {
      await writeDepartureStops(tx, group.ownerId, group.stopIds);
    }
    for (const group of routes) {
      await writeRouteStops(tx, group.ownerId, group.stopIds);
    }
    await tx`
      UPDATE boardings
      SET stop_id = ${targetId}
      WHERE stop_id = ${sourceId}
    `;
    await repointSegmentFares(tx, sourceId, targetId);
    await tx`DELETE FROM stops WHERE id = ${sourceId}`;
    const pins = [pinOf(source.latitude, source.longitude), pinOf(target.latitude, target.longitude)].filter(
      (pin): pin is { latitude: number; longitude: number } => pin !== null,
    );
    return { ok: true as const, tripIds, pins };
  });
  if (saved.ok) {
    scheduleRiderServed(saved.pins);
  }
  return saved.ok ? { ok: true as const, tripIds: saved.tripIds } : saved;
}

function pinOf(
  latitude: number | null,
  longitude: number | null,
): { latitude: number; longitude: number } | null {
  if (latitude === null || longitude === null) {
    return null;
  }
  return { latitude, longitude };
}

const PICKUP_ROLLBACK = "Pickup save rolled back.";

function shapePickup(
  rawName: string,
  rawLatitude: number,
  rawLongitude: number,
  route: readonly LatLng[],
): { ok: true; name: string; latitude: number; longitude: number } | { ok: false; error: string } {
  const name = cleanPickupName(rawName);
  if (!name) {
    return { ok: false, error: PICKUP_NAME_ERROR };
  }
  if (!isLatitude(rawLatitude) || !isLongitude(rawLongitude)) {
    return { ok: false, error: OUTSIDE_ROMANIA_ERROR };
  }
  const latitude = roundCoordinate(rawLatitude);
  const longitude = roundCoordinate(rawLongitude);
  const placed = pinPlace(latitude, longitude);
  if (!placed.ok && placed.error === OUTSIDE_ROMANIA_ERROR) {
    return { ok: false, error: placed.error };
  }
  if (route.length === 0) {
    return { ok: false, error: PICKUP_NEED_ROUTE_ERROR };
  }
  if (!pinNearRoute({ latitude, longitude }, route)) {
    return { ok: false, error: PICKUP_FAR_ERROR };
  }
  return { ok: true, name, latitude, longitude };
}

function pickupSalt(): Promise<string> {
  const scope = globalThis as SaltScope;
  if (!scope.__drumBunPickupSalt) {
    scope.__drumBunPickupSalt = loadSalt().catch((error: unknown) => {
      scope.__drumBunPickupSalt = undefined;
      throw error;
    });
  }
  return scope.__drumBunPickupSalt;
}

async function loadSalt(): Promise<string> {
  const fresh = randomBytes(32).toString("base64url");
  await query(
    (sql) => sql`
      INSERT INTO app_secrets (name, value, created_at)
      VALUES (${SALT_NAME}, ${fresh}, now())
      ON CONFLICT (name) DO NOTHING
    `,
  );
  const rows = await query(
    (sql) => sql<{ value: string }[]>`SELECT value FROM app_secrets WHERE name = ${SALT_NAME}`,
  );
  const value = rows[0]?.value;
  if (!value || value.length < 32) {
    throw new Error("Pickup salt is missing.");
  }
  return value;
}

function hashIp(salt: string, ip: string): string {
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

async function quotaError(sql: SqlTag, driverId: string, ipHash: string): Promise<string | null> {
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-pickup-driver:${driverId}`}))`;
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-pickup-ip:${ipHash}`}))`;
  const [counts] = await sql<{ driver_n: number; ip_n: number }[]>`
    SELECT
      (
        SELECT count(*)::int FROM stops
        WHERE created_by_driver_id = ${driverId}
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Bucharest') AT TIME ZONE 'Europe/Bucharest'
      ) AS driver_n,
      (
        SELECT count(*)::int FROM stops
        WHERE created_ip_hash = ${ipHash}
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Bucharest') AT TIME ZONE 'Europe/Bucharest'
      ) AS ip_n
  `;
  if ((counts?.driver_n ?? 0) >= DRIVER_DAY_LIMIT) {
    return PICKUP_DRIVER_LIMIT_ERROR;
  }
  if ((counts?.ip_n ?? 0) >= IP_DAY_LIMIT) {
    return PICKUP_IP_LIMIT_ERROR;
  }
  return null;
}

async function loadPins(sql: SqlTag): Promise<PinRow[]> {
  return sql<PinRow[]>`
    SELECT id, city_id, name, name_key, latitude, longitude, review_status, created_by_driver_id
    FROM stops
  `;
}

function toNamed(row: PinRow): NamedPin {
  return {
    id: row.id,
    name: row.name,
    nameKey: row.name_key,
    latitude: row.latitude,
    longitude: row.longitude,
  };
}

type DepartureStopRow = {
  id: string;
  position: number;
  latitude: number | null;
  longitude: number | null;
  created_by_driver_id: string | null;
};

async function departureOwned(tx: Tx, departureId: string, driverId: string): Promise<boolean> {
  const [row] = await tx<{ id: string }[]>`
    SELECT d.id
    FROM driver_departures d
    JOIN driver_routes r ON r.id = d.route_id
    WHERE d.id = ${departureId} AND r.driver_id = ${driverId}
  `;
  return Boolean(row);
}

async function departureStopRows(tx: Tx, departureId: string): Promise<DepartureStopRow[]> {
  return tx<DepartureStopRow[]>`
    SELECT s.id, ds.position, s.latitude, s.longitude, s.created_by_driver_id
    FROM driver_departure_stops ds
    JOIN stops s ON s.id = ds.stop_id
    WHERE ds.departure_id = ${departureId}
    ORDER BY ds.position
  `;
}

async function writeDepartureStops(tx: Tx, departureId: string, stopIds: readonly string[]): Promise<void> {
  await tx`DELETE FROM driver_departure_stops WHERE departure_id = ${departureId}`;
  if (stopIds.length === 0) {
    return;
  }
  await tx`
    INSERT INTO driver_departure_stops ${tx(
      stopIds.map((stopId, position) => ({ departure_id: departureId, position, stop_id: stopId })),
      "departure_id",
      "position",
      "stop_id",
    )}
  `;
}

async function writeRouteStops(tx: Tx, routeId: string, stopIds: readonly string[]): Promise<void> {
  await tx`DELETE FROM driver_route_stops WHERE route_id = ${routeId}`;
  if (stopIds.length === 0) {
    return;
  }
  await tx`
    INSERT INTO driver_route_stops ${tx(
      stopIds.map((stopId, position) => ({ route_id: routeId, position, stop_id: stopId })),
      "route_id",
      "position",
      "stop_id",
    )}
  `;
}

function rewriteGroups<T extends { stop_id: string }>(
  rows: readonly T[],
  ownerKey: keyof T & string,
  sourceId: string,
  targetId: string,
): { ownerId: string; stopIds: string[] }[] {
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const ownerId = row[ownerKey];
    if (typeof ownerId !== "string") {
      continue;
    }
    const list = grouped.get(ownerId) ?? [];
    list.push(row.stop_id);
    grouped.set(ownerId, list);
  }
  return [...grouped.entries()].map(([ownerId, stopIds]) => ({
    ownerId,
    stopIds: dedupeMerged(stopIds, sourceId, targetId),
  }));
}

function dedupeMerged(stopIds: readonly string[], sourceId: string, targetId: string): string[] {
  const next: string[] = [];
  for (const id of stopIds) {
    const stopId = id === sourceId ? targetId : id;
    if (!next.includes(stopId)) {
      next.push(stopId);
    }
  }
  return next;
}

async function tripIdsForDepartures(tx: Tx, departureIds: readonly string[]): Promise<string[]> {
  if (departureIds.length === 0) {
    return [];
  }
  const rows = await tx<{ id: string }[]>`
    SELECT id FROM trips WHERE departure_id IN ${tx([...departureIds])}
  `;
  return rows.map((row) => row.id);
}

async function tripIdsForStop(tx: Tx, stopId: string): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    SELECT DISTINCT t.id
    FROM trips t
    WHERE t.departure_id IN (
      SELECT ds.departure_id FROM driver_departure_stops ds WHERE ds.stop_id = ${stopId}
    )
    OR (
      t.departure_id IS NULL
      AND t.route_id IN (
        SELECT rs.route_id FROM driver_route_stops rs WHERE rs.stop_id = ${stopId}
      )
    )
  `;
  return rows.map((row) => row.id);
}

function placeLabel(cityId: string): string {
  return placeById(cityId)?.name ?? "România";
}

function statusLabel(status: string): string {
  if (status === "approved") {
    return "Aprobată";
  }
  if (status === "rejected") {
    return "Respinsă";
  }
  return "În așteptare";
}

function directionRank(label: string): number {
  return label === "Întors" ? 1 : 0;
}

function instant(value: Date | string | null): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return typeof value === "string" ? value : new Date().toISOString();
}
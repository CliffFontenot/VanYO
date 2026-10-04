import { randomInt } from "node:crypto";
import { OPERATOR_LABEL, cityOfStop, endpointStopId, isRealisticDuration, type StopId } from "@/lib/catalog-shared";
import { ensureCityStop } from "@/lib/city-stop";
import { isCityId, type CityId } from "@/lib/corridor";
import { plannedDurationMinutes } from "@/lib/drive-time";
import { query, transaction, type Sql, type Tx } from "@/lib/db";
import { insertDepartureFareOverrides } from "@/lib/segment-fares";
import { isDriverId } from "@/lib/drive-pin";
import { clockAfter, clockInBucharest, minutesBetween, todayInBucharest } from "@/lib/format";
import {
  CODE_ATTEMPTS_ERROR,
  CODE_EXPIRED_ERROR,
  CODE_USED_ERROR,
  CODE_SHAPE_ERROR,
  CODE_WRONG_ERROR,
  IP_LIMIT_ERROR,

  PHONE_ERROR,
  PHONE_LIMIT_ERROR,
  datesForWeekdays,
  formatWeekdays,
  type DirectionDraft,
  type RouteDraft,
  type StopDraft,
} from "@/lib/onboarding";
import { logOnboardingCode, onboardingCodeMatches, randomOnboardingCode, sealOnboardingCode } from "@/lib/onboarding-code";
import { normalizeRomanianPhone } from "@/lib/phone-ro";
import { roundCoordinate } from "@/lib/phone-position";
import { commitPickup, pickupIpHash } from "@/lib/pickup-points";
import { OUTSIDE_ROMANIA_ERROR, pinPlace } from "@/lib/stop-place";
import { cleanStopName, findSameStop, normalizeStopName, type NamedPin } from "@/lib/stop-name";

const REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROUTE_ID_PATTERN =
  /^route-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type CodeRequestResult = { ok: true } | { ok: false; error: string };

export type VerifyResult =
  | {
      ok: true;
      driverId: string;
      next: "profile" | "outbound" | "done";
      name: string | null;
      driveHref: string | null;
    }
  | { ok: false; error: string };

export type DriverProfile = {
  id: string;
  phone: string;
  name: string | null;
  plate: string | null;
  seats: number | null;
  hasRoutes: boolean;
};

export type PendingDriverView = {
  id: string;
  name: string;
  phone: string;
  plate: string;
  seats: number;
  referralCode: string;
  routes: {
    id: string;
    directionLabel: string;
    departures: {
      id: string;
      weekdaysLabel: string;
      departsAt: string;
      priceRon: number;
      stopNames: string[];
    }[];
  }[];
};

type StopRow = {
  id: string;
  city_id: string;
  name: string;
  name_key: string | null;
  latitude: number | null;
  longitude: number | null;
};

type ResolvedStop = {
  id: string;
  name: string;
  cityId: CityId;
  latitude: number | null;
  longitude: number | null;
};

type CodeRow = {
  id: string;
  code_hash: string;
  attempts: number;
  expired: boolean;
};

export async function requestOnboardingCode(phone: string, ip: string): Promise<CodeRequestResult> {
  const normalized = normalizeRomanianPhone(phone);
  if (!normalized) {
    return { ok: false, error: PHONE_ERROR };
  }
  const code = randomOnboardingCode();
  const stored = sealOnboardingCode(code);
  const id = `code-${crypto.randomUUID()}`;
  const limit = await transaction(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('drum-bun-onboarding-codes'))`;
    const [counts] = await tx<{ phone_n: number; ip_n: number }[]>`
      SELECT
        (
          SELECT count(*)::int FROM phone_codes
          WHERE phone = ${normalized} AND created_at > now() - interval '15 minutes'
        ) AS phone_n,
        (
          SELECT count(*)::int FROM phone_codes
          WHERE ip = ${ip} AND created_at > now() - interval '1 hour'
        ) AS ip_n
    `;
    if ((counts?.phone_n ?? 0) >= 3) {
      return "phone" as const;
    }
    if ((counts?.ip_n ?? 0) >= 10) {
      return "ip" as const;
    }
    await tx`
      INSERT INTO phone_codes (id, phone, code_hash, ip, attempts, created_at, expires_at)
      VALUES (
        ${id}, ${normalized}, ${stored}, ${ip}, 0, now(), now() + interval '10 minutes'
      )
    `;
    return null;
  });
  if (limit === "phone") {
    return { ok: false, error: PHONE_LIMIT_ERROR };
  }
  if (limit === "ip") {
    return { ok: false, error: IP_LIMIT_ERROR };
  }
  logOnboardingCode(normalized, code);
  return { ok: true };
}

export async function verifyOnboardingCode(phone: string, code: string, ref: string): Promise<VerifyResult> {
  const normalized = normalizeRomanianPhone(phone);
  if (!normalized) {
    return { ok: false, error: PHONE_ERROR };
  }
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: CODE_SHAPE_ERROR };
  }
  return transaction(async (tx) => {
    const rows = await tx<CodeRow[]>`
      SELECT id, code_hash, attempts, (expires_at <= now()) AS expired
      FROM phone_codes
      WHERE phone = ${normalized}
        AND consumed_at IS NULL
        AND created_at > now() - interval '20 minutes'
      ORDER BY created_at DESC
      FOR UPDATE
    `;
    if (rows.length === 0) {
      return { ok: false, error: CODE_WRONG_ERROR };
    }
    const latest = rows[0];
    if (latest && !latest.expired && Number(latest.attempts) >= 5) {
      return { ok: false, error: CODE_ATTEMPTS_ERROR };
    }
    const active = rows.filter((row) => !row.expired && Number(row.attempts) < 5);
    const match = active.find((row) => onboardingCodeMatches(row.code_hash, code));
    if (!match) {
      if (active.length === 0) {
        return { ok: false, error: latest?.expired ? CODE_EXPIRED_ERROR : CODE_USED_ERROR };
      }
      await tx`UPDATE phone_codes SET attempts = attempts + 1 WHERE id = ${active[0].id}`;
      return { ok: false, error: CODE_WRONG_ERROR };
    }
    await tx`UPDATE phone_codes SET consumed_at = now() WHERE id = ${match.id}`;
    const driverId = await upsertDriver(tx, normalized, ref);
    const profile = await readProfile(tx, driverId);
    if (!profile) {
      return { ok: false, error: CODE_WRONG_ERROR };
    }
    const next = nextStep(profile);
    const driveHref = next === "done" ? await nextDriveHref(tx, driverId) : null;
    return { ok: true, driverId, next, name: profile.name, driveHref };
  });
}

export async function readDriverProfile(driverId: string): Promise<DriverProfile | null> {
  if (!isDriverId(driverId)) {
    return null;
  }
  return query((sql) => readProfile(sql, driverId));
}

export async function saveDriverProfile(
  driverId: string,
  input: { name: string; plate: string; seats: number },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isDriverId(driverId)) {
    return { ok: false, error: "Verifică numărul de telefon ca să continui." };
  }
  const rows = await query(
    (sql) => sql<{ id: string }[]>`
      UPDATE drivers
      SET name = ${input.name}, plate = ${input.plate}, seats = ${input.seats}
      WHERE id = ${driverId}
      RETURNING id
    `,
  );
  if (rows.length === 0) {
    return { ok: false, error: "Contul nu există. Verifică telefonul din nou." };
  }
  return { ok: true };
}

export async function searchStops(
  rawQuery: string,
  driverId: string,
): Promise<{ id: string; name: string; pending: boolean; latitude: number | null; longitude: number | null }[]> {
  const key = normalizeStopName(rawQuery);
  if (key.length < 1 || !isDriverId(driverId)) {
    return [];
  }
  const rows = await query(
    (sql) => sql<
      {
        id: string;
        name: string;
        name_key: string | null;
        latitude: number | null;
        longitude: number | null;
        review_status: string | null;
        created_by_driver_id: string | null;
      }[]
    >`
      SELECT id, name, name_key, latitude, longitude, review_status, created_by_driver_id
      FROM stops
      ORDER BY name
    `,
  );
  return rows
    .filter((row) => stopVisibleToDriver(row.review_status, row.created_by_driver_id, driverId))
    .filter((row) => (row.name_key ?? normalizeStopName(row.name)).includes(key))
    .slice(0, 8)
    .map((row) => ({
      id: row.id,
      name: row.name,
      pending: row.review_status === "pending" && row.created_by_driver_id === driverId,
      latitude: row.latitude,
      longitude: row.longitude,
    }));
}

function stopVisibleToDriver(
  reviewStatus: string | null,
  createdByDriverId: string | null,
  driverId: string,
): boolean {
  if (reviewStatus === null || reviewStatus === "approved") {
    return true;
  }
  return reviewStatus === "pending" && createdByDriverId === driverId;
}

export async function previewNewStop(input: {
  name: string;
  latitude: number;
  longitude: number;
}): Promise<
  | { ok: true; stop: { kind: "existing"; id: string; name: string } | { kind: "new"; name: string; latitude: number; longitude: number } }
  | { ok: false; error: string }
> {
  const name = cleanStopName(input.name);
  if (!name) {
    return { ok: false, error: "Scrie numele opririi." };
  }
  const latitude = roundCoordinate(input.latitude);
  const longitude = roundCoordinate(input.longitude);
  const placed = pinPlace(latitude, longitude);
  if (!placed.ok && placed.error === OUTSIDE_ROMANIA_ERROR) {
    return { ok: false, error: placed.error };
  }
  const stops = await query((sql) => loadNamedPins(sql));
  const same = findSameStop(stops, { nameKey: normalizeStopName(name), latitude, longitude });
  if (same) {
    return { ok: true, stop: { kind: "existing", id: same.id, name: same.name } };
  }
  if (!placed.ok) {
    return { ok: false, error: placed.error };
  }
  return { ok: true, stop: { kind: "new", name, latitude, longitude } };
}

export async function saveDriverRoutes(
  driverId: string,
  outbound: DirectionDraft,
  returnDirection: DirectionDraft | null,
  ip: string,
): Promise<{ ok: true; driveHref: string | null } | { ok: false; error: string }> {
  if (!isDriverId(driverId)) {
    return { ok: false, error: "Verifică numărul de telefon ca să continui." };
  }
  // A failed check must roll back the whole save, or the outbound route would commit
  // without its return and a retry would then see an existing route and stop.
  let failure: string | null = null;
  let ipHash: string;
  try {
    ipHash = await pickupIpHash(ip);
  } catch {
    console.error("[onboarding] pickup salt failed");
    return { ok: false, error: "Nu am putut salva ruta. Încearcă din nou." };
  }
  try {
    return await transaction(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-driver-routes:${driverId}`}))`;
      const profile = await readProfile(tx, driverId);
      if (!profile?.name || profile.seats === null || !profile.plate) {
        return { ok: false, error: "Completează numele, numărul și locurile." };
      }
      const [existing] = await tx<{ id: string }[]>`
        SELECT id FROM driver_routes WHERE driver_id = ${driverId} LIMIT 1
      `;
      if (existing) {
        return { ok: true, driveHref: await nextDriveHref(tx, driverId) };
      }
      const today = todayInBucharest();
      const operatorId = `operator-${driverId}`;
      await tx`
        INSERT INTO operators (id, name, label)
        VALUES (${operatorId}, ${profile.name}, ${"OPERATOR"})
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
      `;
      await tx`UPDATE drivers SET operator_id = ${operatorId} WHERE id = ${driverId}`;
      const pins = await loadNamedPins(tx);
      const outboundSaved = await insertDirection(tx, {
        driverId,
        operatorId,
        operatorName: profile.name,
        seats: profile.seats,
        direction: "outbound",
        directionDraft: outbound,
        today,
        pins,
        ipHash,
      });
      if (!outboundSaved.ok) {
        failure = outboundSaved.error;
        throw new Error(ROUTE_ROLLBACK);
      }
      if (returnDirection) {
        const returnSaved = await insertDirection(tx, {
          driverId,
          operatorId,
          operatorName: profile.name,
          seats: profile.seats,
          direction: "return",
          directionDraft: returnDirection,
          today,
          pins,
          ipHash,
        });
        if (!returnSaved.ok) {
          failure = returnSaved.error;
          throw new Error(ROUTE_ROLLBACK);
        }
      }
      return { ok: true, driveHref: await nextDriveHref(tx, driverId) };
    });
  } catch (error) {
    if (failure) {
      return { ok: false, error: failure };
    }
    throw error;
  }
}

const ROUTE_ROLLBACK = "Route save rolled back.";

export async function listPendingDrivers(): Promise<PendingDriverView[]> {
  const routes = await query(
    (sql) => sql<
      {
        driver_id: string;
        name: string | null;
        phone: string;
        plate: string | null;
        seats: number | null;
        referral_code: string;
        route_id: string;
        direction: string;
        route_weekdays: string;
        route_departs_at: string;
        route_price_ron: number;
        departure_id: string | null;
        departure_weekdays: string | null;
        departure_departs_at: string | null;
        departure_price_ron: number | null;
        departure_position: number | null;
      }[]
    >`
      SELECT
        d.id AS driver_id,
        d.name,
        d.phone,
        d.plate,
        d.seats,
        d.referral_code,
        r.id AS route_id,
        r.direction,
        r.weekdays AS route_weekdays,
        r.departs_at AS route_departs_at,
        r.price_ron AS route_price_ron,
        dep.id AS departure_id,
        dep.weekdays AS departure_weekdays,
        dep.departs_at AS departure_departs_at,
        dep.price_ron AS departure_price_ron,
        dep.position AS departure_position
      FROM driver_routes r
      JOIN drivers d ON d.id = r.driver_id
      LEFT JOIN driver_departures dep ON dep.route_id = r.id
      WHERE r.status = 'pending'
      ORDER BY d.created_at, r.direction, dep.position, dep.departs_at
    `,
  );
  if (routes.length === 0) {
    return [];
  }
  const departureIds = routes.flatMap((route) => (route.departure_id ? [route.departure_id] : []));
  const routeIds = routes.map((route) => route.route_id);
  const stopRows = await query(
    (sql) => sql<{ owner_id: string; position: number; name: string }[]>`
      SELECT rs.route_id AS owner_id, rs.position, s.name
      FROM driver_route_stops rs
      JOIN stops s ON s.id = rs.stop_id
      WHERE rs.route_id IN ${sql(routeIds)}
      UNION ALL
      SELECT ds.departure_id AS owner_id, ds.position, s.name
      FROM driver_departure_stops ds
      JOIN stops s ON s.id = ds.stop_id
      WHERE ds.departure_id IN ${sql(departureIds.length > 0 ? departureIds : ["__none__"])}
      ORDER BY owner_id, position
    `,
  );
  const names = new Map<string, string[]>();
  for (const row of stopRows) {
    const list = names.get(row.owner_id) ?? [];
    list.push(row.name);
    names.set(row.owner_id, list);
  }
  const grouped = new Map<string, PendingDriverView>();
  const seenRoutes = new Map<string, PendingDriverView["routes"][number]>();
  for (const route of routes) {
    let driver = grouped.get(route.driver_id);
    if (!driver) {
      driver = {
        id: route.driver_id,
        name: route.name ?? route.phone,
        phone: route.phone,
        plate: route.plate ?? "",
        seats: route.seats ?? 0,
        referralCode: route.referral_code,
        routes: [],
      };
      grouped.set(route.driver_id, driver);
    }
    let card = seenRoutes.get(route.route_id);
    if (!card) {
      card = {
        id: route.route_id,
        directionLabel: route.direction === "return" ? "Întors" : "Dus",
        departures: [],
      };
      seenRoutes.set(route.route_id, card);
      driver.routes.push(card);
    }
    const departureId = route.departure_id;
    const weekdays = departureId ? route.departure_weekdays : route.route_weekdays;
    const departsAt = departureId ? route.departure_departs_at : route.route_departs_at;
    const priceRon = departureId ? route.departure_price_ron : route.route_price_ron;
    if (!weekdays || !departsAt || priceRon === null) {
      continue;
    }
    const days = weekdays
      .split(",")
      .map((day) => Number(day))
      .filter((day) => Number.isInteger(day));
    card.departures.push({
      id: departureId ?? route.route_id,
      weekdaysLabel: formatWeekdays(days),
      departsAt,
      priceRon,
      stopNames: names.get(departureId ?? route.route_id) ?? [],
    });
  }
  return [...grouped.values()];
}

export async function decideDriverRoute(
  routeId: string,
  status: "approved" | "rejected",
): Promise<{ error: string | null; tripIds: string[] }> {
  if (!ROUTE_ID_PATTERN.test(routeId)) {
    return { error: "Ruta nu există.", tripIds: [] };
  }
  return transaction(async (tx) => {
    const updated = await tx<{ id: string }[]>`
      UPDATE driver_routes
      SET status = ${status}
      WHERE id = ${routeId} AND status = 'pending'
      RETURNING id
    `;
    if (updated.length === 0) {
      return { error: "Ruta a fost deja decisă.", tripIds: [] };
    }
    const trips = await tx<{ id: string }[]>`
      UPDATE trips
      SET status = ${status}
      WHERE route_id = ${routeId} AND status = 'pending'
      RETURNING id
    `;
    return { error: null, tripIds: trips.map((trip) => trip.id) };
  });
}

export async function driverOwnsTrip(driverId: string, tripId: string): Promise<boolean> {
  if (!isDriverId(driverId) || tripId.length === 0 || tripId.length > 80) {
    return false;
  }
  const rows = await query(
    (sql) => sql<{ driver_id: string | null }[]>`
      SELECT driver_id FROM trips WHERE id = ${tripId}
    `,
  );
  return rows[0]?.driver_id === driverId;
}

export async function nextDriveHrefFor(driverId: string): Promise<string | null> {
  if (!isDriverId(driverId)) {
    return null;
  }
  return query((sql) => nextDriveHref(sql, driverId));
}

async function upsertDriver(tx: Tx, phone: string, ref: string): Promise<string> {
  const [existing] = await tx<{ id: string }[]>`SELECT id FROM drivers WHERE phone = ${phone}`;
  if (existing) {
    return existing.id;
  }
  const referredBy = await referrerId(tx, ref);
  const id = `driver-${crypto.randomUUID()}`;
  const referral = await unusedReferral(tx);
  await tx`
    INSERT INTO drivers (id, phone, referral_code, referred_by_driver_id, created_at)
    VALUES (${id}, ${phone}, ${referral}, ${referredBy}, now())
  `;
  return id;
}

async function referrerId(tx: Tx, ref: string): Promise<string | null> {
  const code = ref.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(code)) {
    return null;
  }
  const [row] = await tx<{ id: string }[]>`SELECT id FROM drivers WHERE referral_code = ${code}`;
  return row?.id ?? null;
}

async function unusedReferral(tx: Tx): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let code = "";
    for (let index = 0; index < 8; index += 1) {
      code += REFERRAL_ALPHABET[randomInt(0, REFERRAL_ALPHABET.length)];
    }
    const [found] = await tx<{ id: string }[]>`
      SELECT id FROM drivers WHERE referral_code = ${code}
    `;
    if (!found) {
      return code;
    }
  }
  throw new Error("Could not allocate a referral code.");
}

async function readProfile(sql: Tx | SqlTag, driverId: string): Promise<DriverProfile | null> {
  const [row] = await sql<
    {
      id: string;
      phone: string;
      name: string | null;
      plate: string | null;
      seats: number | null;
      has_routes: boolean;
    }[]
  >`
    SELECT
      d.id,
      d.phone,
      d.name,
      d.plate,
      d.seats,
      EXISTS (SELECT 1 FROM driver_routes r WHERE r.driver_id = d.id) AS has_routes
    FROM drivers d
    WHERE d.id = ${driverId}
  `;
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    phone: row.phone,
    name: row.name,
    plate: row.plate,
    seats: row.seats,
    hasRoutes: row.has_routes,
  };
}

function nextStep(profile: DriverProfile): "profile" | "outbound" | "done" {
  if (!profile.name || !profile.plate || profile.seats === null) {
    return "profile";
  }
  if (!profile.hasRoutes) {
    return "outbound";
  }
  return "done";
}

async function nextDriveHref(sql: Tx | SqlTag, driverId: string): Promise<string | null> {
  const rows = await sql<{ id: string; service_date: string; departs_at: string; direction: string }[]>`
    SELECT t.id, t.service_date, t.departs_at, r.direction
    FROM trips t
    JOIN driver_routes r ON r.id = t.route_id
    WHERE t.driver_id = ${driverId} AND t.status IN ('pending', 'approved')
  `;
  const today = todayInBucharest();
  const clock = clockInBucharest();
  const sorted = rows.slice().sort((left, right) => {
    const byDate = left.service_date.localeCompare(right.service_date);
    if (byDate !== 0) {
      return byDate;
    }
    const byTime = left.departs_at.localeCompare(right.departs_at);
    if (byTime !== 0) {
      return byTime;
    }
    return directionRank(left.direction) - directionRank(right.direction);
  });
  const upcoming = sorted.find(
    (trip) => trip.service_date > today || (trip.service_date === today && trip.departs_at >= clock),
  );
  const chosen = upcoming ?? sorted[0];
  return chosen ? `/drive/${chosen.id}` : null;
}

function directionRank(direction: string): number {
  return direction === "return" ? 1 : 0;
}

async function insertDirection(
  tx: Tx,
  input: {
    driverId: string;
    operatorId: string;
    operatorName: string;
    seats: number;
    direction: "outbound" | "return";
    directionDraft: DirectionDraft;
    today: string;
    pins: NamedPin[];
    ipHash: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const prepared: PreparedDeparture[] = [];
  for (const draft of input.directionDraft.departures) {
    const ready = await prepareDeparture(tx, draft, input.pins, input.today, input.driverId, input.ipHash);
    if (!ready.ok) {
      return ready;
    }
    prepared.push(ready.departure);
  }
  const first = prepared[0];
  if (!first) {
    return { ok: false, error: "Adaugă cel puțin o plecare." };
  }
  const routeId = `route-${crypto.randomUUID()}`;
  await tx`
    INSERT INTO driver_routes (
      id, driver_id, direction, weekdays, departs_at, price_ron, status, created_at
    ) VALUES (
      ${routeId}, ${input.driverId}, ${input.direction}, ${first.weekdays},
      ${first.departsAt}, ${first.priceRon}, ${"pending"}, now()
    )
  `;
  await insertRouteStops(tx, routeId, first.stops);
  const tripRows: TripInsert[] = [];
  for (let index = 0; index < prepared.length; index += 1) {
    const departure = prepared[index];
    if (!departure) {
      continue;
    }
    const departureId = `departure-${crypto.randomUUID()}`;
    await tx`
      INSERT INTO driver_departures (
        id, route_id, position, weekdays, departs_at, price_ron, created_at
      ) VALUES (
        ${departureId}, ${routeId}, ${index}, ${departure.weekdays},
        ${departure.departsAt}, ${departure.priceRon}, now()
      )
    `;
    await insertDepartureStops(tx, departureId, departure.stops);
    const savedFares = await insertDepartureFareOverrides(
      tx,
      departureId,
      departure.stops.map((stop) => stop.id),
      departure.priceRon,
      departure.fareOverrides,
    );
    if (!savedFares.ok) {
      return savedFares;
    }
    for (const date of departure.dates) {
      tripRows.push(
        tripInsert({
          date,
          fromStopId: departure.fromStopId,
          toStopId: departure.toStopId,
          departsAt: departure.departsAt,
          arrivesAt: departure.arrivesAt,
          priceRon: departure.priceRon,
          operatorId: input.operatorId,
          operatorName: input.operatorName,
          seats: input.seats,
          driverId: input.driverId,
          routeId,
          departureId,
          status: "pending",
        }),
      );
    }
  }
  await insertTrips(tx, tripRows);
  return { ok: true };
}

type PreparedDeparture = {
  stops: ResolvedStop[];
  weekdays: string;
  departsAt: string;
  arrivesAt: string;
  priceRon: number;
  fareOverrides: RouteDraft["fareOverrides"];
  fromStopId: StopId;
  toStopId: StopId;
  dates: string[];
};

async function prepareDeparture(
  tx: Tx,
  draft: RouteDraft,
  pins: NamedPin[],
  today: string,
  driverId: string,
  ipHash: string,
): Promise<{ ok: true; departure: PreparedDeparture } | { ok: false; error: string }> {
  const resolved = await resolveStops(tx, draft.stops, pins, driverId, ipHash);
  if (!resolved.ok) {
    return resolved;
  }
  const stops = resolved.stops;
  const seen = new Set<string>();
  for (const stop of stops) {
    if (seen.has(stop.id)) {
      return { ok: false, error: "Oprirea apare de două ori pe rută." };
    }
    seen.add(stop.id);
  }
  const fromCity = stops[0]?.cityId;
  const toCity = stops[stops.length - 1]?.cityId;
  if (!fromCity || !toCity || fromCity === toCity) {
    return { ok: false, error: "Prima și ultima oprire trebuie să fie în orașe diferite." };
  }
  const fromStopId = endpointStopId(fromCity);
  const toStopId = endpointStopId(toCity);
  if (!fromStopId || !toStopId) {
    return { ok: false, error: "Alege un oraș din România." };
  }
  await ensureCityStop(tx, fromCity);
  await ensureCityStop(tx, toCity);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const minutes = await plannedDurationMinutes(
    fromStopId,
    toStopId,
    coordinate(first),
    coordinate(last),
  );
  const arrivesAt = minutes ? clockAfter(draft.departsAt, minutes) : null;
  if (!arrivesAt) {
    return {
      ok: false,
      error: "Alege o oră de plecare mai devreme. Sosirea trebuie să rămână în aceeași zi.",
    };
  }
  const dates = datesForWeekdays(draft.weekdays, today);
  if (dates.length === 0) {
    return { ok: false, error: "Alege cel puțin o zi." };
  }
  return {
    ok: true,
    departure: {
      stops,
      weekdays: draft.weekdays.slice().sort((left, right) => left - right).join(","),
      departsAt: draft.departsAt,
      arrivesAt,
      priceRon: draft.priceRon,
      fareOverrides: draft.fareOverrides,
      fromStopId,
      toStopId,
      dates,
    },
  };
}

function coordinate(stop: ResolvedStop | undefined): { latitude: number; longitude: number } | null {
  if (!stop || stop.latitude === null || stop.longitude === null) {
    return null;
  }
  return { latitude: stop.latitude, longitude: stop.longitude };
}

async function resolveStops(
  tx: Tx,
  drafts: readonly StopDraft[],
  pins: NamedPin[],
  driverId: string,
  ipHash: string,
): Promise<{ ok: true; stops: ResolvedStop[] } | { ok: false; error: string }> {
  // Shared with the next route on the same save, so a stop added by the outbound route
  // is reused by the return route instead of being inserted twice.
  const known = pins;
  const route = await draftRouteLine(tx, drafts);
  const resolved: ResolvedStop[] = [];
  for (const draft of drafts) {
    if (draft.kind === "existing") {
      const row = await stopById(tx, draft.id);
      if (!row || !isCityId(row.city_id)) {
        return { ok: false, error: "O oprire aleasă nu mai există." };
      }
      resolved.push({
        id: row.id,
        name: row.name,
        cityId: row.city_id,
        latitude: row.latitude,
        longitude: row.longitude,
      });
      continue;
    }
    if (draft.pickup) {
      const placed = await commitPickup(tx, {
        driverId,
        ipHash,
        name: draft.name,
        latitude: draft.latitude,
        longitude: draft.longitude,
        route,
        known,
      });
      if (!placed.ok) {
        return placed;
      }
      resolved.push({
        id: placed.stop.id,
        name: placed.stop.name,
        cityId: placed.stop.cityId,
        latitude: placed.stop.latitude,
        longitude: placed.stop.longitude,
      });
      continue;
    }
    const latitude = roundCoordinate(draft.latitude);
    const longitude = roundCoordinate(draft.longitude);
    const nameKey = normalizeStopName(draft.name);
    const placed = pinPlace(latitude, longitude);
    if (!placed.ok && placed.error === OUTSIDE_ROMANIA_ERROR) {
      return { ok: false, error: placed.error };
    }
    const same = findSameStop(known, { nameKey, latitude, longitude });
    if (same) {
      const row = await stopById(tx, same.id);
      if (!row || !isCityId(row.city_id)) {
        return { ok: false, error: "O oprire aleasă nu mai există." };
      }
      resolved.push({
        id: row.id,
        name: row.name,
        cityId: row.city_id,
        latitude: row.latitude,
        longitude: row.longitude,
      });
      continue;
    }
    if (!placed.ok) {
      return { ok: false, error: placed.error };
    }
    const cityId = placed.cityId;
    const id = `stop-${crypto.randomUUID()}`;
    await tx`
      INSERT INTO stops (id, city_id, name, label, latitude, longitude, name_key)
      VALUES (
        ${id}, ${cityId}, ${draft.name}, ${"OPERATOR"}, ${latitude}, ${longitude}, ${nameKey}
      )
    `;
    known.push({ id, name: draft.name, nameKey, latitude, longitude });
    resolved.push({ id, name: draft.name, cityId, latitude, longitude });
  }
  if (resolved.length < 2) {
    return { ok: false, error: "Adaugă cel puțin două opriri, în ordine." };
  }
  return { ok: true, stops: resolved };
}

async function draftRouteLine(tx: Tx, drafts: readonly StopDraft[]): Promise<{ latitude: number; longitude: number }[]> {
  const line: { latitude: number; longitude: number }[] = [];
  for (const draft of drafts) {
    if (draft.kind === "existing") {
      const row = await stopById(tx, draft.id);
      if (row && row.latitude !== null && row.longitude !== null) {
        line.push({ latitude: row.latitude, longitude: row.longitude });
      }
      continue;
    }
    if (!draft.pickup) {
      line.push({ latitude: roundCoordinate(draft.latitude), longitude: roundCoordinate(draft.longitude) });
    }
  }
  return line;
}

async function stopById(tx: Tx, id: string): Promise<StopRow | null> {
  const [row] = await tx<StopRow[]>`
    SELECT id, city_id, name, name_key, latitude, longitude
    FROM stops
    WHERE id = ${id}
  `;
  return row ?? null;
}

type SqlTag = Sql | Tx;

async function loadNamedPins(sql: SqlTag): Promise<NamedPin[]> {
  const rows = await sql<StopRow[]>`
    SELECT id, city_id, name, name_key, latitude, longitude
    FROM stops
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    nameKey: row.name_key,
    latitude: row.latitude,
    longitude: row.longitude,
  }));
}

type TripInsert = {
  id: string;
  label: typeof OPERATOR_LABEL;
  day_offset: null;
  service_date: string;
  from_stop_id: StopId;
  to_stop_id: StopId;
  departs_at: string;
  arrives_at: string;
  price_ron: number;
  operator_id: string;
  operator_name: string;
  seats_left: number;
  location_url: null;
  status: "pending" | "approved";
  driver_id: string;
  route_id: string;
  departure_id: string;
};

function tripInsert(input: {
  date: string;
  fromStopId: StopId;
  toStopId: StopId;
  departsAt: string;
  arrivesAt: string;
  priceRon: number;
  operatorId: string;
  operatorName: string;
  seats: number;
  driverId: string;
  routeId: string;
  departureId: string;
  status: "pending" | "approved";
}): TripInsert {
  return {
    id: `operator-${crypto.randomUUID()}`,
    label: OPERATOR_LABEL,
    day_offset: null,
    service_date: input.date,
    from_stop_id: input.fromStopId,
    to_stop_id: input.toStopId,
    departs_at: input.departsAt,
    arrives_at: input.arrivesAt,
    price_ron: input.priceRon,
    operator_id: input.operatorId,
    operator_name: input.operatorName,
    seats_left: input.seats,
    location_url: null,
    status: input.status,
    driver_id: input.driverId,
    route_id: input.routeId,
    departure_id: input.departureId,
  };
}

async function insertRouteStops(tx: Tx, routeId: string, stops: readonly ResolvedStop[]): Promise<void> {
  if (stops.length === 0) {
    return;
  }
  await tx`
    INSERT INTO driver_route_stops ${tx(
      stops.map((stop, position) => ({ route_id: routeId, position, stop_id: stop.id })),
      "route_id",
      "position",
      "stop_id",
    )}
  `;
}

async function insertDepartureStops(
  tx: Tx,
  departureId: string,
  stops: readonly ResolvedStop[],
): Promise<void> {
  if (stops.length === 0) {
    return;
  }
  await tx`
    INSERT INTO driver_departure_stops ${tx(
      stops.map((stop, position) => ({ departure_id: departureId, position, stop_id: stop.id })),
      "departure_id",
      "position",
      "stop_id",
    )}
  `;
}

/** One statement, so a 21-day direction with several departures stays inside the query timeout. */
async function insertTrips(tx: Tx, rows: readonly TripInsert[]): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  await tx`
    INSERT INTO trips ${tx(rows, "id", "label", "day_offset", "service_date", "from_stop_id", "to_stop_id", "departs_at", "arrives_at", "price_ron", "operator_id", "operator_name", "seats_left", "location_url", "status", "driver_id", "route_id", "departure_id")}
  `;
}

type HorizonRow = {
  id: string;
  route_id: string;
  weekdays: string;
  departs_at: string;
  price_ron: number;
  driver_id: string;
  operator_name: string | null;
  seats: number | null;
  operator_id: string | null;
  taken_dates: string[] | null;
  known_arrives: string | null;
  origin_lat: number | null;
  origin_lng: number | null;
  dest_lat: number | null;
  dest_lng: number | null;
};

const HORIZON_RECHECK_MS = 5 * 60 * 1000;

function horizonThrottle(): Map<string, number> {
  const scope = globalThis as typeof globalThis & { __drumBunHorizon?: Map<string, number> };
  if (!scope.__drumBunHorizon) {
    scope.__drumBunHorizon = new Map();
  }
  return scope.__drumBunHorizon;
}

/** Fill an approved direction out to 21 days when a rider searches and the series is short. */
export async function extendShortDepartures(from: StopId, to: StopId, today: string): Promise<void> {
  const fromCity = cityOfStop(from);
  const toCity = cityOfStop(to);
  if (!fromCity || !toCity || fromCity === toCity) {
    return;
  }
  // A search runs this. Check each city pair at most every few minutes per process.
  const throttle = horizonThrottle();
  const pairKey = `${fromCity}:${toCity}:${today}`;
  const lastRun = throttle.get(pairKey) ?? 0;
  if (Date.now() - lastRun < HORIZON_RECHECK_MS) {
    return;
  }
  throttle.set(pairKey, Date.now());
  if (throttle.size > 200) {
    for (const key of [...throttle.keys()].slice(0, 100)) {
      throttle.delete(key);
    }
  }
  await transaction(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-horizon:${fromCity}:${toCity}`}))`;
    const rows = await tx<HorizonRow[]>`
      SELECT
        d.id,
        d.route_id,
        d.weekdays,
        d.departs_at,
        d.price_ron,
        r.driver_id,
        dv.name AS operator_name,
        dv.seats,
        dv.operator_id,
        (
          SELECT COALESCE(array_agg(t.service_date), '{}')
          FROM trips t
          WHERE t.label = ${OPERATOR_LABEL}
            AND t.service_date IS NOT NULL
            AND (
              t.departure_id = d.id
              OR (
                t.departure_id IS NULL
                AND t.route_id = d.route_id
                AND t.departs_at = d.departs_at
              )
            )
        ) AS taken_dates,
        (
          SELECT t.arrives_at
          FROM trips t
          WHERE t.departure_id = d.id
            AND t.departs_at = d.departs_at
            AND t.arrives_at IS NOT NULL
          ORDER BY t.service_date DESC
          LIMIT 1
        ) AS known_arrives,
        origin.latitude AS origin_lat,
        origin.longitude AS origin_lng,
        dest.latitude AS dest_lat,
        dest.longitude AS dest_lng
      FROM driver_departures d
      JOIN driver_routes r ON r.id = d.route_id AND r.status = 'approved'
      JOIN drivers dv ON dv.id = r.driver_id
      JOIN LATERAL (
        SELECT s.city_id, s.latitude, s.longitude
        FROM driver_departure_stops ds
        JOIN stops s ON s.id = ds.stop_id
        WHERE ds.departure_id = d.id
        ORDER BY ds.position ASC
        LIMIT 1
      ) origin ON true
      JOIN LATERAL (
        SELECT s.city_id, s.latitude, s.longitude
        FROM driver_departure_stops ds
        JOIN stops s ON s.id = ds.stop_id
        WHERE ds.departure_id = d.id
        ORDER BY ds.position DESC
        LIMIT 1
      ) dest ON true
      WHERE origin.city_id = ${fromCity}
        AND dest.city_id = ${toCity}
    `;
    const rowsToAdd: TripInsert[] = [];
    for (const row of rows) {
      const seats = row.seats;
      if (
        seats === null ||
        !Number.isInteger(seats) ||
        !row.operator_id ||
        !row.operator_name
      ) {
        continue;
      }
      const arrivesAt = await arrivalForHorizon(row, from, to);
      if (!arrivesAt) {
        continue;
      }
      const weekdays = row.weekdays
        .split(",")
        .map((day) => Number(day))
        .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7);
      const taken = takenDateSet(row.taken_dates);
      for (const date of datesForWeekdays(weekdays, today)) {
        if (taken.has(date)) {
          continue;
        }
        rowsToAdd.push(
          tripInsert({
            date,
            fromStopId: from,
            toStopId: to,
            departsAt: row.departs_at,
            arrivesAt,
            priceRon: row.price_ron,
            operatorId: row.operator_id,
            operatorName: row.operator_name,
            seats,
            driverId: row.driver_id,
            routeId: row.route_id,
            departureId: row.id,
            status: "approved",
          }),
        );
        taken.add(date);
      }
    }
    if (rowsToAdd.length > 0) {
      await ensureCityStop(tx, fromCity);
      await ensureCityStop(tx, toCity);
      await insertTrips(tx, rowsToAdd);
    }
  });
}

async function arrivalForHorizon(row: HorizonRow, from: StopId, to: StopId): Promise<string | null> {
  if (typeof row.known_arrives === "string") {
    try {
      const copied = minutesBetween(row.departs_at, row.known_arrives);
      if (isRealisticDuration(from, to, copied)) {
        return row.known_arrives;
      }
    } catch {
      // A copied clock that does not parse falls through to the planned duration.
    }
  }
  const minutes = await plannedDurationMinutes(
    from,
    to,
    finitePin(row.origin_lat, row.origin_lng),
    finitePin(row.dest_lat, row.dest_lng),
  );
  return minutes ? clockAfter(row.departs_at, minutes) : null;
}

function finitePin(latitude: number | null, longitude: number | null): { latitude: number; longitude: number } | null {
  if (typeof latitude !== "number" || typeof longitude !== "number") {
    return null;
  }
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  return { latitude, longitude };
}

function takenDateSet(value: string[] | string | null): Set<string> {
  if (Array.isArray(value)) {
    return new Set(value);
  }
  if (typeof value !== "string" || value.length === 0) {
    return new Set();
  }
  return new Set(
    value
      .replace(/[{}]/g, "")
      .split(",")
      .map((item) => item.replaceAll('"', "").trim())
      .filter((item) => item.length > 0),
  );
}

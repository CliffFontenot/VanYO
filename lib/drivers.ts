import { randomInt } from "node:crypto";
import { OPERATOR_LABEL, corridorDurationMinutes, resolveStopId, type StopId } from "@/lib/catalog-shared";
import { isCityId, type CityId } from "@/lib/corridor";
import { query, transaction, type Sql, type Tx } from "@/lib/db";
import { isDriverId } from "@/lib/drive-pin";
import { clockAfter, clockInBucharest, todayInBucharest } from "@/lib/format";
import {
  CODE_ATTEMPTS_ERROR,
  CODE_EXPIRED_ERROR,
  CODE_USED_ERROR,
  CODE_SHAPE_ERROR,
  CODE_WRONG_ERROR,
  IP_LIMIT_ERROR,
  OUTSIDE_CORRIDOR_ERROR,
  PHONE_ERROR,
  PHONE_LIMIT_ERROR,
  datesForWeekdays,
  formatWeekdays,
  type RouteDraft,
  type StopDraft,
} from "@/lib/onboarding";
import { logOnboardingCode, onboardingCodeMatches, randomOnboardingCode, sealOnboardingCode } from "@/lib/onboarding-code";
import { normalizeRomanianPhone } from "@/lib/phone-ro";
import { roundCoordinate } from "@/lib/phone-position";
import { cityForPin } from "@/lib/stop-place";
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
    weekdaysLabel: string;
    departsAt: string;
    priceRon: number;
    stopNames: string[];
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

export async function searchStops(rawQuery: string): Promise<{ id: string; name: string }[]> {
  const key = normalizeStopName(rawQuery);
  if (key.length < 1) {
    return [];
  }
  const rows = await query(
    (sql) => sql<{ id: string; name: string; name_key: string | null }[]>`
      SELECT id, name, name_key FROM stops ORDER BY name
    `,
  );
  return rows
    .filter((row) => (row.name_key ?? normalizeStopName(row.name)).includes(key))
    .slice(0, 8)
    .map((row) => ({ id: row.id, name: row.name }));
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
  const stops = await query((sql) => loadNamedPins(sql));
  const same = findSameStop(stops, { nameKey: normalizeStopName(name), latitude, longitude });
  if (same) {
    return { ok: true, stop: { kind: "existing", id: same.id, name: same.name } };
  }
  if (!cityForPin(latitude, longitude)) {
    return { ok: false, error: OUTSIDE_CORRIDOR_ERROR };
  }
  return { ok: true, stop: { kind: "new", name, latitude, longitude } };
}

export async function saveDriverRoutes(
  driverId: string,
  outbound: RouteDraft,
  returnRoute: RouteDraft | null,
): Promise<{ ok: true; driveHref: string | null } | { ok: false; error: string }> {
  if (!isDriverId(driverId)) {
    return { ok: false, error: "Verifică numărul de telefon ca să continui." };
  }
  // A failed check must roll back the whole save, or the outbound route would commit
  // without its return and a retry would then see an existing route and stop.
  let failure: string | null = null;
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
      const outboundSaved = await insertRoute(tx, {
        driverId,
        operatorId,
        operatorName: profile.name,
        seats: profile.seats,
        direction: "outbound",
        draft: outbound,
        today,
        pins,
      });
      if (!outboundSaved.ok) {
        failure = outboundSaved.error;
        throw new Error(ROUTE_ROLLBACK);
      }
      if (returnRoute) {
        const returnSaved = await insertRoute(tx, {
          driverId,
          operatorId,
          operatorName: profile.name,
          seats: profile.seats,
          direction: "return",
          draft: returnRoute,
          today,
          pins,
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
        weekdays: string;
        departs_at: string;
        price_ron: number;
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
        r.weekdays,
        r.departs_at,
        r.price_ron
      FROM driver_routes r
      JOIN drivers d ON d.id = r.driver_id
      WHERE r.status = 'pending'
      ORDER BY d.created_at, r.direction
    `,
  );
  if (routes.length === 0) {
    return [];
  }
  const stopRows = await query(
    (sql) => sql<{ route_id: string; position: number; name: string }[]>`
      SELECT rs.route_id, rs.position, s.name
      FROM driver_route_stops rs
      JOIN stops s ON s.id = rs.stop_id
      WHERE rs.route_id IN ${sql(routes.map((route) => route.route_id))}
      ORDER BY rs.route_id, rs.position
    `,
  );
  const names = new Map<string, string[]>();
  for (const row of stopRows) {
    const list = names.get(row.route_id) ?? [];
    list.push(row.name);
    names.set(row.route_id, list);
  }
  const grouped = new Map<string, PendingDriverView>();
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
    const days = route.weekdays
      .split(",")
      .map((day) => Number(day))
      .filter((day) => Number.isInteger(day));
    driver.routes.push({
      id: route.route_id,
      directionLabel: route.direction === "return" ? "Întors" : "Dus",
      weekdaysLabel: formatWeekdays(days),
      departsAt: route.departs_at,
      priceRon: route.price_ron,
      stopNames: names.get(route.route_id) ?? [],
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

async function insertRoute(
  tx: Tx,
  input: {
    driverId: string;
    operatorId: string;
    operatorName: string;
    seats: number;
    direction: "outbound" | "return";
    draft: RouteDraft;
    today: string;
    pins: NamedPin[];
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const resolved = await resolveStops(tx, input.draft.stops, input.pins);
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
  const fromStopId = resolveStopId(fromCity);
  const toStopId = resolveStopId(toCity);
  if (!fromStopId || !toStopId) {
    return { ok: false, error: OUTSIDE_CORRIDOR_ERROR };
  }
  const minutes = corridorDurationMinutes(fromStopId, toStopId);
  const arrivesAt = minutes ? clockAfter(input.draft.departsAt, minutes) : null;
  if (!arrivesAt) {
    return {
      ok: false,
      error: "Alege o oră de plecare mai devreme. Sosirea trebuie să rămână în aceeași zi.",
    };
  }
  const dates = datesForWeekdays(input.draft.weekdays, input.today);
  if (dates.length === 0) {
    return { ok: false, error: "Alege cel puțin o zi." };
  }
  const routeId = `route-${crypto.randomUUID()}`;
  const weekdays = input.draft.weekdays.slice().sort((left, right) => left - right).join(",");
  await tx`
    INSERT INTO driver_routes (
      id, driver_id, direction, weekdays, departs_at, price_ron, status, created_at
    ) VALUES (
      ${routeId}, ${input.driverId}, ${input.direction}, ${weekdays},
      ${input.draft.departsAt}, ${input.draft.priceRon}, ${"pending"}, now()
    )
  `;
  for (let position = 0; position < stops.length; position += 1) {
    const stop = stops[position];
    if (!stop) {
      continue;
    }
    await tx`
      INSERT INTO driver_route_stops (route_id, position, stop_id)
      VALUES (${routeId}, ${position}, ${stop.id})
    `;
  }
  for (const date of dates) {
    await insertTrip(tx, {
      date,
      fromStopId,
      toStopId,
      departsAt: input.draft.departsAt,
      arrivesAt,
      priceRon: input.draft.priceRon,
      operatorId: input.operatorId,
      operatorName: input.operatorName,
      seats: input.seats,
      driverId: input.driverId,
      routeId,
    });
  }
  return { ok: true };
}

async function resolveStops(
  tx: Tx,
  drafts: readonly StopDraft[],
  pins: NamedPin[],
): Promise<{ ok: true; stops: ResolvedStop[] } | { ok: false; error: string }> {
  // Shared with the next route on the same save, so a stop added by the outbound route
  // is reused by the return route instead of being inserted twice.
  const known = pins;
  const resolved: ResolvedStop[] = [];
  for (const draft of drafts) {
    if (draft.kind === "existing") {
      const row = await stopById(tx, draft.id);
      if (!row || !isCityId(row.city_id)) {
        return { ok: false, error: "O oprire aleasă nu mai există." };
      }
      resolved.push({ id: row.id, name: row.name, cityId: row.city_id });
      continue;
    }
    const latitude = roundCoordinate(draft.latitude);
    const longitude = roundCoordinate(draft.longitude);
    const nameKey = normalizeStopName(draft.name);
    const same = findSameStop(known, { nameKey, latitude, longitude });
    if (same) {
      const row = await stopById(tx, same.id);
      if (!row || !isCityId(row.city_id)) {
        return { ok: false, error: "O oprire aleasă nu mai există." };
      }
      resolved.push({ id: row.id, name: row.name, cityId: row.city_id });
      continue;
    }
    const cityId = cityForPin(latitude, longitude);
    if (!cityId) {
      return { ok: false, error: OUTSIDE_CORRIDOR_ERROR };
    }
    const id = `stop-${crypto.randomUUID()}`;
    await tx`
      INSERT INTO stops (id, city_id, name, label, latitude, longitude, name_key)
      VALUES (
        ${id}, ${cityId}, ${draft.name}, ${"OPERATOR"}, ${latitude}, ${longitude}, ${nameKey}
      )
    `;
    known.push({ id, name: draft.name, nameKey, latitude, longitude });
    resolved.push({ id, name: draft.name, cityId });
  }
  if (resolved.length < 2) {
    return { ok: false, error: "Adaugă cel puțin două opriri, în ordine." };
  }
  return { ok: true, stops: resolved };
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

async function insertTrip(
  tx: Tx,
  input: {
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
  },
): Promise<void> {
  const id = `operator-${crypto.randomUUID()}`;
  await tx`
    INSERT INTO trips (
      id, label, day_offset, service_date, from_stop_id, to_stop_id,
      departs_at, arrives_at, price_ron, operator_id, operator_name,
      seats_left, location_url, status, driver_id, route_id
    ) VALUES (
      ${id}, ${OPERATOR_LABEL}, ${null}, ${input.date},
      ${input.fromStopId}, ${input.toStopId}, ${input.departsAt}, ${input.arrivesAt},
      ${input.priceRon}, ${input.operatorId}, ${input.operatorName}, ${input.seats},
      ${null}, ${"pending"}, ${input.driverId}, ${input.routeId}
    )
  `;
}

import { headers } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { boardingForName, readBoardings, type Boarding } from "@/lib/boardings";
import { browserOriginFrom } from "@/lib/checkout-origin";
import { query, transaction } from "@/lib/db";
import { getDeparture } from "@/lib/departures";
import { clientIp } from "@/lib/drive-access";
import {
  bucharestWallTimeMs,
  delayMinutesFromChoice,
  formatRideWhen,
  rideEta,
  rideShareExpiresAtMs,
  rideUpdatedLabel,
} from "@/lib/ride-eta";
import { allowRideApi, allowRideCreate } from "@/lib/ride-rate";
import {
  RIDE_ETA_LIVE_CAPTION,
  RIDE_ETA_SCHEDULED_CAPTION,
  RIDE_LOCATION_NOT_LIVE,
  RIDE_SHARE_CREATE_FAILED,
  RIDE_SHARE_LIMIT_MESSAGE,
  RIDE_SHARE_NEEDS_BOARDING,
  RIDE_SHARE_UNKNOWN_MESSAGE,
  driverFirstName,
  publicPlate,
  type RideFollowView,
} from "@/lib/ride-share-public";
import { hashRideToken, newRideToken } from "@/lib/ride-token";
import { formatDateRo, isIsoDate } from "@/lib/format";
import { CORRIDOR_STOP_PINS } from "@/lib/ocazie";
import { isLatitude, isLongitude } from "@/lib/phone-position";
import { shownStops } from "@/lib/route-stops";
import { isRunCode, type RunCode } from "@/lib/run";
import { isDelayChoice, isOperatorStatusCode, statusForTrip, type DelayChoice, type OperatorStatusCode } from "@/lib/trip-status";
import { SAMPLE_LABEL, isCatalogStopId, knownStop } from "@/lib/trips";

const TOKEN_INPUT_MAX = 128;
const MAX_LINKS_PER_BOARDING = 3;
const ABSENT_TRIP_ID = "absent-ride-share";
const ABSENT_TRIP_DATE = "1970-01-01";

export type RideShareResult =
  | { ok: true; path: string; url: string | null }
  | { ok: false; message: string };

export type RideReadResult =
  | { ok: true; view: RideFollowView }
  | { ok: false; status: 410 | 429; message: string };

/**
 * Prove the boarding the way a payment does: trip, date, and the rider's name.
 * A trip id on its own is not enough.
 */
export async function createRideShareForRider(input: {
  tripId: string;
  date: string;
  name: string;
}): Promise<RideShareResult> {
  const boardings = await readBoardings();
  const boarding = boardingForName(boardings, input.tripId, input.date, input.name);
  if (!boarding) {
    return { ok: false, message: RIDE_SHARE_NEEDS_BOARDING };
  }
  return issueForBoarding(boarding);
}

/**
 * The Stripe return path already proved this boarding id by verifying the Checkout Session.
 * cache() keeps one render from issuing two tokens if the page runs the loader twice.
 */
export const createRideShareForBoarding = cache(async (boardingId: string): Promise<RideShareResult> => {
  const boardings = await readBoardings();
  const boarding = boardings.find((item) => item.id === boardingId);
  if (!boarding) {
    return { ok: false, message: RIDE_SHARE_NEEDS_BOARDING };
  }
  return issueForBoarding(boarding);
});

/** Same Romanian response for an unknown token, an expired link, a finished run, and a removed boarding. */
export async function readPublicRide(token: string): Promise<RideReadResult> {
  await connection();
  const ip = await clientIp();
  const tokenHash = hashRideToken(boundedToken(token));
  if (!allowRideApi(ip, tokenHash)) {
    return { ok: false, status: 429, message: RIDE_SHARE_LIMIT_MESSAGE };
  }

  const share = await findShare(tokenHash);
  const runCode = await runCodeFor(share?.tripId ?? ABSENT_TRIP_ID, share?.tripDate ?? ABSENT_TRIP_DATE);
  const now = Date.now();
  if (!share || !share.boardingPresent || share.expiresAtMs <= now || runCode === "finished") {
    return { ok: false, status: 410, message: RIDE_SHARE_UNKNOWN_MESSAGE };
  }

  const view = await buildView(share, runCode, now);
  if (!view) {
    return { ok: false, status: 410, message: RIDE_SHARE_UNKNOWN_MESSAGE };
  }
  return { ok: true, view };
}

async function issueForBoarding(boarding: Boarding): Promise<RideShareResult> {
  await connection();
  const trip = await getDeparture(boarding.tripId);
  if (!trip) {
    return { ok: false, message: "Cursa nu există." };
  }
  const scheduledMs = bucharestWallTimeMs(boarding.date, trip.arrivesAt);
  if (scheduledMs === null) {
    return { ok: false, message: RIDE_SHARE_CREATE_FAILED };
  }
  const ip = await clientIp();
  if (!allowRideCreate(ip)) {
    return { ok: false, message: RIDE_SHARE_LIMIT_MESSAGE };
  }

  const token = newRideToken();
  const tokenHash = hashRideToken(token);
  const expiresAt = new Date(rideShareExpiresAtMs(scheduledMs));
  await transaction(async (tx) => {
    await tx`
      INSERT INTO ride_shares (
        token_hash, boarding_id, trip_id, trip_date, created_at, expires_at
      ) VALUES (
        ${tokenHash}, ${boarding.id}, ${boarding.tripId}, ${boarding.date}, clock_timestamp(), ${expiresAt}
      )
    `;
    // Keep the 3 newest links for this boarding; drop links that ended more than a day ago.
    await tx`
      DELETE FROM ride_shares
      WHERE boarding_id = ${boarding.id}
        AND token_hash NOT IN (
          SELECT token_hash FROM ride_shares
          WHERE boarding_id = ${boarding.id}
          ORDER BY created_at DESC
          LIMIT ${MAX_LINKS_PER_BOARDING}
        )
    `;
    await tx`DELETE FROM ride_shares WHERE expires_at < now() - interval '1 day'`;
  });

  const path = `/urmareste/${token}`;
  return { ok: true, path, url: await absoluteShareUrl(path) };
}

type ShareHit = {
  tripId: string;
  tripDate: string;
  expiresAtMs: number;
  boardingPresent: boolean;
};

async function findShare(tokenHash: string): Promise<ShareHit | null> {
  const rows = await query(
    (sql) => sql<{ trip_id: string; trip_date: string; expires_at: Date | string; boarding_id: string | null }[]>`
      SELECT s.trip_id, s.trip_date, s.expires_at, b.id AS boarding_id
      FROM ride_shares s
      LEFT JOIN boardings b ON b.id = s.boarding_id
      WHERE s.token_hash = ${tokenHash}
    `,
  );
  const row = rows[0];
  if (!row) {
    return null;
  }
  const expiresAtMs = instantMs(row.expires_at);
  if (expiresAtMs === null) {
    return null;
  }
  return {
    tripId: row.trip_id,
    tripDate: row.trip_date,
    expiresAtMs,
    boardingPresent: typeof row.boarding_id === "string" && row.boarding_id.length > 0,
  };
}

async function runCodeFor(tripId: string, tripDate: string): Promise<RunCode | null> {
  const rows = await query(
    (sql) => sql<{ code: string }[]>`
      SELECT code
      FROM run_states
      WHERE trip_id = ${tripId} AND trip_date = ${tripDate} AND source = ${"operator"}
      ORDER BY updated_at DESC, seq DESC
      LIMIT 1
    `,
  );
  const code = rows[0]?.code ?? "";
  return isRunCode(code) ? code : null;
}

async function buildView(share: ShareHit, runCode: RunCode | null, now: number): Promise<RideFollowView | null> {
  if (runCode === "finished" || !isIsoDate(share.tripDate)) {
    return null;
  }
  const [trip, fix, choice, operatorCode, face] = await Promise.all([
    getDeparture(share.tripId),
    readFix(share.tripId),
    readRiderChoice(share.tripId, share.tripDate),
    readOperatorCode(share.tripId, share.tripDate),
    readTripFace(share.tripId),
  ]);
  if (!trip) {
    return null;
  }
  const scheduledMs = bucharestWallTimeMs(share.tripDate, trip.arrivesAt);
  if (scheduledMs === null) {
    return null;
  }

  const route = shownStops(trip);
  const last = route[route.length - 1];
  const dropoff = last ? await stopPin(last.id) : null;
  const eta = rideEta({
    nowMs: now,
    scheduledArrivalMs: scheduledMs,
    delayMinutes: delayMinutesFromChoice(choice),
    position: fix,
    dropoff,
  });
  const status = statusForTrip(
    share.tripId,
    share.tripDate,
    choice
      ? [
          {
            id: "ride",
            tripId: share.tripId,
            date: share.tripDate,
            choice,
            source: "rider",
            reportedAt: "1970-01-01T00:00:00.000Z",
          },
        ]
      : [],
    operatorCode
      ? [
          {
            tripId: share.tripId,
            date: share.tripDate,
            code: operatorCode,
            source: "operator",
            updatedAt: "1970-01-01T00:00:00.000Z",
          },
        ]
      : [],
  );

  const sample = trip.label === SAMPLE_LABEL;
  const driverTrip = !sample && Boolean(face?.driverId);
  const namedDriver = driverTrip ? driverFirstName(face?.name ?? null) : null;
  const plate = driverTrip ? publicPlate(face?.plate ?? null) : null;
  // A driver trip stores the full name on the trip. The follow page shows the first name and plate only.
  const operatorName = driverTrip ? null : blankToNull(trip.operator);

  const live = eta.live && fix !== null;
  return {
    stops: route.map((stop) => stop.name),
    date: share.tripDate,
    dateLabel: formatDateRo(share.tripDate),
    departsAt: trip.departsAt,
    arrivesAt: trip.arrivesAt,
    statusCode: status.code,
    statusLabel: status.label,
    minutesLabel: status.minutesLabel,
    runCode,
    sample,
    live,
    locationNote: live ? null : RIDE_LOCATION_NOT_LIVE,
    updatedLabel: live && fix ? rideUpdatedLabel(fix.recordedAtMs, now) : null,
    latitude: live && fix ? fix.latitude : null,
    longitude: live && fix ? fix.longitude : null,
    etaCaption: live ? RIDE_ETA_LIVE_CAPTION : RIDE_ETA_SCHEDULED_CAPTION,
    etaLabel: live ? formatRideWhen(eta.arrivalAtMs, share.tripDate) : trip.arrivesAt,
    driverFirstName: namedDriver,
    plate,
    operatorName,
  };
}

async function readFix(
  tripId: string,
): Promise<{ latitude: number; longitude: number; recordedAtMs: number } | null> {
  const rows = await query(
    (sql) => sql<{ latitude: number; longitude: number; recorded_at: string }[]>`
      SELECT latitude, longitude, recorded_at
      FROM positions
      WHERE trip_id = ${tripId}
    `,
  );
  const row = rows[0];
  if (!row || !isLatitude(row.latitude) || !isLongitude(row.longitude)) {
    return null;
  }
  const recordedAtMs = Date.parse(row.recorded_at);
  if (!Number.isFinite(recordedAtMs)) {
    return null;
  }
  return { latitude: row.latitude, longitude: row.longitude, recordedAtMs };
}

async function readRiderChoice(tripId: string, tripDate: string): Promise<DelayChoice | null> {
  const rows = await query(
    (sql) => sql<{ choice: string }[]>`
      SELECT choice
      FROM delay_reports
      WHERE trip_id = ${tripId} AND trip_date = ${tripDate} AND source = ${"rider"}
      ORDER BY seq DESC
      LIMIT 1
    `,
  );
  const choice = rows[0]?.choice ?? "";
  return isDelayChoice(choice) ? choice : null;
}

async function readOperatorCode(tripId: string, tripDate: string): Promise<OperatorStatusCode | null> {
  const rows = await query(
    (sql) => sql<{ code: string }[]>`
      SELECT code
      FROM operator_statuses
      WHERE trip_id = ${tripId} AND trip_date = ${tripDate} AND source = ${"operator"}
      ORDER BY seq DESC
      LIMIT 1
    `,
  );
  const code = rows[0]?.code ?? "";
  return isOperatorStatusCode(code) ? code : null;
}

async function readTripFace(
  tripId: string,
): Promise<{ driverId: string | null; name: string | null; plate: string | null } | null> {
  const rows = await query(
    (sql) => sql<{ driver_id: string | null; name: string | null; plate: string | null }[]>`
      SELECT t.driver_id, d.name, d.plate
      FROM trips t
      LEFT JOIN drivers d ON d.id = t.driver_id
      WHERE t.id = ${tripId}
    `,
  );
  const row = rows[0];
  if (!row) {
    return null;
  }
  return { driverId: row.driver_id, name: row.name, plate: row.plate };
}

async function stopPin(stopId: string): Promise<{ latitude: number; longitude: number } | null> {
  const rows = await query(
    (sql) => sql<{ latitude: number | null; longitude: number | null }[]>`
      SELECT latitude, longitude
      FROM stops
      WHERE id = ${stopId}
    `,
  );
  const row = rows[0];
  if (row && isLatitude(row.latitude) && isLongitude(row.longitude)) {
    return { latitude: row.latitude, longitude: row.longitude };
  }
  if (isCatalogStopId(stopId)) {
    return CORRIDOR_STOP_PINS[stopId];
  }
  const known = knownStop(stopId);
  if (known) {
    return { latitude: known.latitude, longitude: known.longitude };
  }
  return null;
}

async function absoluteShareUrl(path: string): Promise<string | null> {
  const headerList = await headers();
  const origin = browserOriginFrom(
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "",
    headerList.get("x-forwarded-proto") ?? "",
  );
  if (!origin) {
    return null;
  }
  return `${origin}${path}`;
}

function boundedToken(token: string): string {
  return token.slice(0, TOKEN_INPUT_MAX);
}

function instantMs(value: Date | string): number | null {
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function blankToNull(value: string): string | null {
  const cleaned = value.trim();
  return cleaned.length > 0 ? cleaned : null;
}

import { query } from "@/lib/db";
import { isIsoDate, todayInBucharest } from "@/lib/format";
import type { RunCode } from "@/lib/run";

const DRIVER_ID_MAX = 80;
const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;

/**
 * One Go online session, or one GPS share per driver per Bucharest day.
 * Failures stay inside the caller so a missed row never blocks the drive page.
 */
export async function noteDriverRun(tripId: string, code: RunCode, atIso: string): Promise<void> {
  const driverId = await driverIdForTrip(tripId);
  if (!driverId) {
    return;
  }
  const day = bucharestDay(atIso);
  if (!day) {
    return;
  }
  if (code === "in-progress") {
    await query(
      (sql) => sql`
        INSERT INTO driver_activity (
          id, driver_id, trip_id, service_day, kind, started_at, ended_at, label
        ) VALUES (
          ${`act-${crypto.randomUUID()}`}, ${driverId}, ${tripId}, ${day}, ${"online"},
          ${atIso}, ${null}, ${"LIVE"}
        )
      `,
    );
    return;
  }
  await query(
    (sql) => sql`
      UPDATE driver_activity
      SET ended_at = ${atIso}
      WHERE id = (
        SELECT id
        FROM driver_activity
        WHERE driver_id = ${driverId}
          AND trip_id = ${tripId}
          AND service_day = ${day}
          AND kind = ${"online"}
          AND label = ${"LIVE"}
          AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1
      )
    `,
  );
}

/** At most one GPS row per driver per day. The position table keeps only the latest point. */
export async function noteDriverGps(tripId: string, atIso: string): Promise<void> {
  const driverId = await driverIdForTrip(tripId);
  if (!driverId) {
    return;
  }
  const day = bucharestDay(atIso);
  if (!day) {
    return;
  }
  await query(
    (sql) => sql`
      INSERT INTO driver_activity (
        id, driver_id, trip_id, service_day, kind, started_at, ended_at, label
      ) VALUES (
        ${`act-${crypto.randomUUID()}`}, ${driverId}, ${tripId}, ${day}, ${"gps"},
        ${atIso}, ${null}, ${"LIVE"}
      )
      ON CONFLICT (driver_id, service_day) WHERE kind = 'gps' DO NOTHING
    `,
  );
}

async function driverIdForTrip(tripId: string): Promise<string | null> {
  if (!TRIP_ID_PATTERN.test(tripId)) {
    return null;
  }
  const rows = await query(
    (sql) => sql<{ driver_id: string | null }[]>`
      SELECT driver_id FROM trips WHERE id = ${tripId}
    `,
  );
  const driverId = rows[0]?.driver_id ?? "";
  if (!driverId || driverId.length > DRIVER_ID_MAX) {
    return null;
  }
  return driverId;
}

function bucharestDay(atIso: string): string | null {
  const date = new Date(atIso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const day = todayInBucharest(date);
  return isIsoDate(day) ? day : null;
}

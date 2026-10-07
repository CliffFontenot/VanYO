import { connection } from "next/server";
import { query } from "@/lib/db";
import { cityName, isCityId } from "@/lib/corridor";
import { isIsoDate, todayInBucharest } from "@/lib/format";
import { isRiderKey } from "@/lib/rider-key";
import { PAID_STATUS } from "@/lib/test-payment";
import {
  ALL_ROUTES,
  DAY_WINDOW,
  PLOIESTI_BUCHAREST_ROUTE,
  WEEK_WINDOW,
  buildSnapshot,
  csvDays,
  type DayRow,
  type StatBooking,
  type StatDriverSession,
  type StatRun,
  type StatsSnapshot,
} from "@/lib/validation-math";

export type RouteOption = {
  id: string;
  label: string;
};

export type ValidationDashboard = {
  filter: string;
  granularity: "day" | "week";
  options: RouteOption[];
  snapshot: StatsSnapshot;
  includesSample: boolean;
  today: string;
};

const OPEN_CAP_MINUTES = 12 * 60;

export async function readValidationDashboard(
  filter: string,
  granularity: string,
): Promise<ValidationDashboard> {
  await connection();
  const today = todayInBucharest();
  const [bookings, runs, sessions, includesSample] = await Promise.all([
    loadBookings(),
    loadRuns(),
    loadSessions(today),
    loadSampleFlag(),
  ]);
  const chosen = knownFilter(filter, bookings, runs);
  const grain = granularity === "week" ? "week" : "day";
  return {
    filter: chosen,
    granularity: grain,
    options: routeOptions(bookings, runs),
    snapshot: buildSnapshot({
      bookings,
      runs,
      sessions,
      filter: chosen,
      granularity: grain,
      today,
      window: grain === "week" ? WEEK_WINDOW : DAY_WINDOW,
    }),
    includesSample,
    today,
  };
}

export async function dailyStatsCsv(filter: string): Promise<string> {
  await connection();
  const today = todayInBucharest();
  const [bookings, runs, sessions] = await Promise.all([
    loadBookings(),
    loadRuns(),
    loadSessions(today),
  ]);
  const chosen = knownFilter(filter, bookings, runs);
  const rows = csvDays({ bookings, runs, sessions, filter: chosen, today });
  const label = routeOptions(bookings, runs).find((option) => option.id === chosen)?.label ?? chosen;
  return toCsv(rows, label);
}

export function statsHref(filter: string, granularity: "day" | "week"): string {
  const params = new URLSearchParams();
  if (filter !== ALL_ROUTES) {
    params.set("ruta", filter);
  }
  if (granularity === "week") {
    params.set("grupare", "saptamana");
  }
  const query = params.toString();
  return query ? `/admin/statistici?${query}` : "/admin/statistici";
}

export function csvHref(filter: string): string {
  return filter === ALL_ROUTES
    ? "/admin/statistici/export"
    : `/admin/statistici/export?ruta=${encodeURIComponent(filter)}`;
}

async function loadBookings(): Promise<StatBooking[]> {
  const rows = await query(
    (sql) => sql<BookingRow[]>`
      SELECT
        p.id, p.amount_ron, p.fee_bani, p.headcount, p.paid_at, p.trip_id, p.trip_date, p.rider_key,
        b.name_key,
        fs.city_id AS from_city,
        ts.city_id AS to_city
      FROM payments p
      LEFT JOIN boardings b ON p.subject = ${"boarding"} AND b.id = p.subject_id
      LEFT JOIN trips t ON t.id = p.trip_id
      LEFT JOIN stops fs ON fs.id = COALESCE(p.from_stop_id, t.from_stop_id)
      LEFT JOIN stops ts ON ts.id = COALESCE(p.to_stop_id, t.to_stop_id)
      WHERE p.status = ${PAID_STATUS} AND p.label = ${"TEST"}
    `,
  );
  return rows.flatMap((row) => {
    const paidDay = row.paid_at ? todayInBucharest(new Date(row.paid_at)) : row.trip_date;
    if (!isIsoDate(paidDay) || !isIsoDate(row.trip_date)) {
      return [];
    }
    return [
      {
        riderId: riderIdentity(row),
        paidDay,
        amountRon: row.amount_ron,
        feeBani: row.fee_bani ?? 0,
        headcount: row.headcount,
        tripId: row.trip_id,
        tripDate: row.trip_date,
        fromCity: row.from_city,
        toCity: row.to_city,
      },
    ];
  });
}

async function loadRuns(): Promise<StatRun[]> {
  const rows = await query(
    (sql) => sql<RunRow[]>`
      SELECT DISTINCT r.trip_id, r.trip_date, fs.city_id AS from_city, ts.city_id AS to_city
      FROM run_states r
      JOIN trips t ON t.id = r.trip_id
      LEFT JOIN stops fs ON fs.id = t.from_stop_id
      LEFT JOIN stops ts ON ts.id = t.to_stop_id
      WHERE r.code IN (${"in-progress"}, ${"finished"})
    `,
  );
  return rows.flatMap((row) => {
    if (!isIsoDate(row.trip_date)) {
      return [];
    }
    return [
      {
        tripId: row.trip_id,
        tripDate: row.trip_date,
        fromCity: row.from_city,
        toCity: row.to_city,
      },
    ];
  });
}

async function loadSessions(today: string): Promise<StatDriverSession[]> {
  const now = new Date();
  const rows = await query(
    (sql) => sql<ActivityRow[]>`
      SELECT
        a.driver_id, a.service_day, a.kind, a.started_at, a.ended_at,
        fs.city_id AS from_city, ts.city_id AS to_city
      FROM driver_activity a
      LEFT JOIN trips t ON t.id = a.trip_id
      LEFT JOIN stops fs ON fs.id = t.from_stop_id
      LEFT JOIN stops ts ON ts.id = t.to_stop_id
    `,
  );
  return rows.flatMap((row) => {
    if (!isIsoDate(row.service_day)) {
      return [];
    }
    return [
      {
        driverId: row.driver_id,
        day: row.service_day,
        fromCity: row.from_city,
        toCity: row.to_city,
        minutes: row.kind === "online" ? onlineMinutes(row, today, now) : null,
      },
    ];
  });
}

async function loadSampleFlag(): Promise<boolean> {
  const rows = await query(
    (sql) => sql<{ sample: boolean }[]>`
      SELECT (
        EXISTS (
          SELECT 1
          FROM payments p
          JOIN trips t ON t.id = p.trip_id
          WHERE p.status = ${PAID_STATUS} AND t.label = ${"SAMPLE"}
        )
        OR EXISTS (SELECT 1 FROM driver_activity WHERE label = ${"SAMPLE"})
      ) AS sample
    `,
  );
  return Boolean(rows[0]?.sample);
}

function onlineMinutes(row: ActivityRow, today: string, now: Date): number | null {
  const start = new Date(row.started_at);
  const startMs = start.getTime();
  if (!Number.isFinite(startMs)) {
    return null;
  }
  const ended = row.ended_at ? new Date(row.ended_at).getTime() : Number.NaN;
  const cap = startMs + OPEN_CAP_MINUTES * 60_000;
  const endMs = Number.isFinite(ended) ? ended : Math.min(now.getTime(), cap);
  if (row.service_day > today) {
    return null;
  }
  const minutes = Math.round((endMs - startMs) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 0) {
    return null;
  }
  return Math.min(minutes, OPEN_CAP_MINUTES);
}

function riderIdentity(row: BookingRow): string {
  if (row.rider_key && isRiderKey(row.rider_key)) {
    return `device:${row.rider_key}`;
  }
  if (row.name_key) {
    return `name:${row.name_key}`;
  }
  return `payment:${row.id}`;
}

function knownFilter(filter: string, bookings: readonly StatBooking[], runs: readonly StatRun[]): string {
  const options = routeOptions(bookings, runs);
  return options.some((option) => option.id === filter) ? filter : ALL_ROUTES;
}

function routeOptions(bookings: readonly StatBooking[], runs: readonly StatRun[]): RouteOption[] {
  const options: RouteOption[] = [
    { id: ALL_ROUTES, label: "Toate rutele" },
    { id: PLOIESTI_BUCHAREST_ROUTE, label: "Ploiești–București" },
  ];
  const seen = new Set(options.map((option) => option.id));
  for (const item of [...bookings, ...runs]) {
    if (!item.fromCity || !item.toCity || item.fromCity === item.toCity) {
      continue;
    }
    const id = `${item.fromCity}>${item.toCity}`;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    options.push({
      id,
      label: `${placeLabel(item.fromCity)} → ${placeLabel(item.toCity)}`,
    });
  }
  return options;
}

function placeLabel(cityId: string): string {
  return isCityId(cityId) ? cityName(cityId) : cityId;
}

function toCsv(rows: readonly DayRow[], routeLabel: string): string {
  const header = [
    "date",
    "route",
    "paid_bookings",
    "gmv_ron",
    "vanyo_fee_ron",
    "stripe_cost_estimate_ron",
    "unique_riders",
    "new_riders",
    "returning_riders",
    "drivers_online",
    "avg_online_minutes",
    "departures_run",
    "departures_with_booking",
    "avg_vanyo_seats",
  ];
  const lines = [
    "# VanYO daily stats. GMV is the ticket fare plus the booking fee actually collected. Fee is 2.49 RON per seat, or 1 RON when the per-seat fare is under 10. Older payments with no fee stored count as 0. Stripe cost is an estimate: 1.5% + 1 RON per charge. Counts only.",
    header.join(","),
    ...rows.map((row) =>
      [
        row.key,
        csvCell(routeLabel),
        row.paidBookings,
        (row.gmvBani / 100).toFixed(2),
        (row.feeBani / 100).toFixed(2),
        (row.stripeBani / 100).toFixed(2),
        row.uniqueRiders,
        row.newRiders,
        row.returningRiders,
        row.driversOnline,
        row.avgOnlineMinutes ?? "",
        row.departuresRun,
        row.departuresWithBooking,
        row.avgSeats ?? "",
      ].join(","),
    ),
  ];
  return `\uFEFF${lines.join("\n")}\n`;
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value) || /^[=+\-@]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

type BookingRow = {
  id: string;
  amount_ron: number;
  fee_bani: number | null;
  headcount: number;
  paid_at: string | null;
  trip_id: string;
  trip_date: string;
  rider_key: string | null;
  name_key: string | null;
  from_city: string | null;
  to_city: string | null;
};

type RunRow = {
  trip_id: string;
  trip_date: string;
  from_city: string | null;
  to_city: string | null;
};

type ActivityRow = {
  driver_id: string;
  service_day: string;
  kind: string;
  started_at: string | Date;
  ended_at: string | Date | null;
  from_city: string | null;
  to_city: string | null;
};

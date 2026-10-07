import { stripeCostForChargeBani } from "@/lib/booking-fee";
import { addDays, isoWeekday, isIsoDate } from "@/lib/format";

/** Riders counted as stopped only after this many quiet days. */
export const QUIET_DAYS = 14;
export const REPEAT_DAYS = 30;
export const COHORT_WEEKS = 6;
export const DAY_WINDOW = 28;
export const WEEK_WINDOW = 12;
export const CSV_DAYS = 90;

export const ALL_ROUTES = "all";
export const PLOIESTI_BUCHAREST_ROUTE = "ploiesti-bucharest";

export type StatBooking = {
  riderId: string;
  paidDay: string;
  /** Ticket fare, whole RON. */
  amountRon: number;
  /** Booking fee actually collected, in bani. Zero when the fee was not charged. */
  feeBani: number;
  headcount: number;
  tripId: string;
  tripDate: string;
  fromCity: string | null;
  toCity: string | null;
};

export type StatRun = {
  tripId: string;
  tripDate: string;
  fromCity: string | null;
  toCity: string | null;
};

export type StatDriverSession = {
  driverId: string;
  day: string;
  fromCity: string | null;
  toCity: string | null;
  /** Null when the driver only shared GPS and minutes cannot be derived. */
  minutes: number | null;
};

export type DayRow = {
  key: string;
  label: string;
  paidBookings: number;
  /** Ticket fare plus collected booking fee, in bani. */
  gmvBani: number;
  feeBani: number;
  stripeBani: number;
  uniqueRiders: number;
  newRiders: number;
  returningRiders: number;
  driversOnline: number;
  avgOnlineMinutes: number | null;
  departuresRun: number;
  departuresWithBooking: number;
  avgSeats: number | null;
};

export type CohortRow = {
  weekStart: string;
  size: number;
  weeks: { riders: number; share: number | null }[];
};

export type StatsSnapshot = {
  rows: DayRow[];
  repeatRate: number | null;
  repeatEligible: number;
  repeaters: number;
  stoppedAfter: [number, number, number];
  cohorts: CohortRow[];
  totals: DayRow;
};

export function routeMatches(
  filter: string,
  fromCity: string | null,
  toCity: string | null,
): boolean {
  if (filter === ALL_ROUTES) {
    return true;
  }
  if (!fromCity || !toCity) {
    return false;
  }
  if (filter === PLOIESTI_BUCHAREST_ROUTE) {
    const pair = new Set([fromCity, toCity]);
    return pair.has("ploiesti") && pair.has("bucharest");
  }
  return filter === `${fromCity}>${toCity}`;
}

export function weekStart(isoDate: string): string {
  return addDays(isoDate, 1 - isoWeekday(isoDate));
}

export function buildSnapshot(input: {
  bookings: readonly StatBooking[];
  runs: readonly StatRun[];
  sessions: readonly StatDriverSession[];
  filter: string;
  granularity: "day" | "week";
  today: string;
  window: number;
}): StatsSnapshot {
  const bookings = input.bookings.filter(
    (booking) =>
      isIsoDate(booking.paidDay) && routeMatches(input.filter, booking.fromCity, booking.toCity),
  );
  const runs = input.runs.filter((run) => routeMatches(input.filter, run.fromCity, run.toCity));
  const sessions = input.sessions.filter((session) =>
    routeMatches(input.filter, session.fromCity, session.toCity),
  );
  const firstDay = firstPaidDay(bookings);
  const keys =
    input.granularity === "week" ? weekKeys(input.today, input.window) : dayKeys(input.today, input.window);
  const rows = keys.map((key) =>
    rowFor(key, input.granularity, bookings, runs, sessions, firstDay, input.today),
  );
  const repeat = repeatRate(bookings, input.today);
  const totals = totalsFor(rows);
  const windowStart = keys[0] ?? input.today;
  const windowEnd =
    input.granularity === "day"
      ? (keys[keys.length - 1] ?? input.today)
      : addDays(keys[keys.length - 1] ?? input.today, 6);
  const windowBookings = bookings.filter(
    (booking) => booking.paidDay >= windowStart && booking.paidDay <= windowEnd,
  );
  const windowRiders = new Set(windowBookings.map((booking) => booking.riderId));
  let fresh = 0;
  let returning = 0;
  for (const riderId of windowRiders) {
    const first = firstDay.get(riderId);
    if (first && first >= windowStart && first <= windowEnd) {
      fresh += 1;
    } else if (first && first < windowStart) {
      returning += 1;
    }
  }
  totals.uniqueRiders = windowRiders.size;
  totals.newRiders = fresh;
  totals.returningRiders = returning;
  return {
    rows,
    repeatRate: repeat.rate,
    repeatEligible: repeat.eligible,
    repeaters: repeat.repeaters,
    stoppedAfter: stoppedCounts(bookings, input.today),
    cohorts: cohortTable(bookings, input.today),
    totals,
  };
}

export function csvDays(input: {
  bookings: readonly StatBooking[];
  runs: readonly StatRun[];
  sessions: readonly StatDriverSession[];
  filter: string;
  today: string;
}): DayRow[] {
  const snapshot = buildSnapshot({ ...input, granularity: "day", window: CSV_DAYS });
  return snapshot.rows;
}

function rowFor(
  key: string,
  granularity: "day" | "week",
  bookings: readonly StatBooking[],
  runs: readonly StatRun[],
  sessions: readonly StatDriverSession[],
  firstDay: Map<string, string>,
  today: string,
): DayRow {
  const inBucket = (day: string) => (granularity === "day" ? day === key : weekStart(day) === key);
  const bucketBookings = bookings.filter((booking) => inBucket(booking.paidDay));
  const riders = new Set(bucketBookings.map((booking) => booking.riderId));
  let fresh = 0;
  let returning = 0;
  for (const riderId of riders) {
    const first = firstDay.get(riderId);
    if (!first) {
      continue;
    }
    if (inBucket(first)) {
      fresh += 1;
    } else if (first < (granularity === "day" ? key : addDays(key, 7))) {
      returning += 1;
    }
  }
  let gmvBani = 0;
  let feeBani = 0;
  let stripeBani = 0;
  for (const booking of bucketBookings) {
    const collectedFee = booking.feeBani > 0 ? booking.feeBani : 0;
    const chargedBani = booking.amountRon * 100 + collectedFee;
    gmvBani += chargedBani;
    feeBani += collectedFee;
    stripeBani += stripeCostForChargeBani(chargedBani);
  }

  const bucketRuns = runs.filter((run) => inBucket(run.tripDate));
  const runKeys = new Set(bucketRuns.map((run) => `${run.tripId}|${run.tripDate}`));
  const bookedOnRun = new Set<string>();
  let seatsOnRun = 0;
  for (const booking of bookings) {
    const id = `${booking.tripId}|${booking.tripDate}`;
    if (!runKeys.has(id) || !inBucket(booking.tripDate)) {
      continue;
    }
    bookedOnRun.add(id);
    seatsOnRun += booking.headcount;
  }

  const driverMinutes = new Map<string, number | null>();
  for (const session of sessions) {
    if (!inBucket(session.day) || session.day > today) {
      continue;
    }
    const current = driverMinutes.get(session.driverId);
    if (current === undefined) {
      driverMinutes.set(session.driverId, session.minutes);
      continue;
    }
    if (current === null) {
      driverMinutes.set(session.driverId, session.minutes);
      continue;
    }
    if (session.minutes !== null) {
      driverMinutes.set(session.driverId, current + session.minutes);
    }
  }
  const timed = [...driverMinutes.values()].filter((minutes): minutes is number => minutes !== null);
  const avgOnlineMinutes =
    timed.length === 0 ? null : Math.round(timed.reduce((sum, minutes) => sum + minutes, 0) / timed.length);

  return {
    key,
    label: key,
    paidBookings: bucketBookings.length,
    gmvBani,
    feeBani,
    stripeBani,
    uniqueRiders: riders.size,
    newRiders: fresh,
    returningRiders: returning,
    driversOnline: driverMinutes.size,
    avgOnlineMinutes,
    departuresRun: runKeys.size,
    departuresWithBooking: bookedOnRun.size,
    avgSeats: runKeys.size === 0 ? null : Math.round((seatsOnRun / runKeys.size) * 10) / 10,
  };
}

function totalsFor(rows: readonly DayRow[]): DayRow {
  const totals = emptyRow("total");
  let minuteWeight = 0;
  let minuteSum = 0;
  let seatWeight = 0;
  let seatSum = 0;
  for (const row of rows) {
    totals.paidBookings += row.paidBookings;
    totals.gmvBani += row.gmvBani;
    totals.feeBani += row.feeBani;
    totals.stripeBani += row.stripeBani;
    totals.departuresRun += row.departuresRun;
    totals.departuresWithBooking += row.departuresWithBooking;
    if (row.avgOnlineMinutes !== null && row.driversOnline > 0) {
      minuteWeight += row.driversOnline;
      minuteSum += row.avgOnlineMinutes * row.driversOnline;
    }
    if (row.avgSeats !== null && row.departuresRun > 0) {
      seatWeight += row.departuresRun;
      seatSum += row.avgSeats * row.departuresRun;
    }
  }
  totals.avgOnlineMinutes = minuteWeight === 0 ? null : Math.round(minuteSum / minuteWeight);
  totals.avgSeats = seatWeight === 0 ? null : Math.round((seatSum / seatWeight) * 10) / 10;
  return totals;
}

function emptyRow(key: string): DayRow {
  return {
    key,
    label: key,
    paidBookings: 0,
    gmvBani: 0,
    feeBani: 0,
    stripeBani: 0,
    uniqueRiders: 0,
    newRiders: 0,
    returningRiders: 0,
    driversOnline: 0,
    avgOnlineMinutes: null,
    departuresRun: 0,
    departuresWithBooking: 0,
    avgSeats: null,
  };
}

function firstPaidDay(bookings: readonly StatBooking[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const booking of bookings) {
    const current = first.get(booking.riderId);
    if (!current || booking.paidDay < current) {
      first.set(booking.riderId, booking.paidDay);
    }
  }
  return first;
}

function repeatRate(
  bookings: readonly StatBooking[],
  today: string,
): { rate: number | null; eligible: number; repeaters: number } {
  const byRider = groupDays(bookings);
  const cutoff = addDays(today, -REPEAT_DAYS);
  let eligible = 0;
  let repeaters = 0;
  for (const days of byRider.values()) {
    const first = days[0];
    if (!first || first > cutoff) {
      continue;
    }
    eligible += 1;
    const second = days[1];
    const limit = addDays(first, REPEAT_DAYS);
    if (second && second <= limit) {
      repeaters += 1;
    }
  }
  return {
    rate: eligible === 0 ? null : repeaters / eligible,
    eligible,
    repeaters,
  };
}

function stoppedCounts(bookings: readonly StatBooking[], today: string): [number, number, number] {
  const quietBefore = addDays(today, -QUIET_DAYS);
  const counts: [number, number, number] = [0, 0, 0];
  for (const days of groupDays(bookings).values()) {
    const last = days[days.length - 1];
    if (!last || last > quietBefore) {
      continue;
    }
    if (days.length === 1 || days.length === 2 || days.length === 3) {
      counts[days.length - 1] += 1;
    }
  }
  return counts;
}

function cohortTable(bookings: readonly StatBooking[], today: string): CohortRow[] {
  const byRider = groupDays(bookings);
  const groups = new Map<string, { riderId: string; days: string[] }[]>();
  for (const [riderId, days] of byRider) {
    const start = weekStart(days[0] ?? today);
    const list = groups.get(start) ?? [];
    list.push({ riderId, days });
    groups.set(start, list);
  }
  const currentWeek = weekStart(today);
  const oldest = addDays(currentWeek, -7 * 11);
  return [...groups.entries()]
    .filter(([start]) => start >= oldest && start <= currentWeek)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([start, riders]) => ({
      weekStart: start,
      size: riders.length,
      weeks: Array.from({ length: COHORT_WEEKS }, (_, offset) => {
        const week = addDays(start, offset * 7);
        if (week > currentWeek) {
          return { riders: 0, share: null };
        }
        const present = riders.filter((rider) =>
          rider.days.some((day) => weekStart(day) === week),
        ).length;
        return { riders: present, share: riders.length === 0 ? 0 : present / riders.length };
      }),
    }));
}

function groupDays(bookings: readonly StatBooking[]): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  for (const booking of bookings) {
    const days = grouped.get(booking.riderId) ?? [];
    days.push(booking.paidDay);
    grouped.set(booking.riderId, days);
  }
  for (const days of grouped.values()) {
    days.sort((left, right) => left.localeCompare(right));
  }
  return grouped;
}

function dayKeys(today: string, window: number): string[] {
  const keys: string[] = [];
  for (let index = window - 1; index >= 0; index -= 1) {
    keys.push(addDays(today, -index));
  }
  return keys;
}

function weekKeys(today: string, window: number): string[] {
  const current = weekStart(today);
  const keys: string[] = [];
  for (let index = window - 1; index >= 0; index -= 1) {
    keys.push(addDays(current, -7 * index));
  }
  return keys;
}

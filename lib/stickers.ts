import { cityName, isCityId, type CityId } from "@/lib/corridor";
import { query } from "@/lib/db";
import { isDriverId } from "@/lib/drive-pin";
import { formatRon } from "@/lib/format";
import { formatWeekdays } from "@/lib/onboarding";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export type StickerDeparture = {
  time: string;
  days: string;
};

export type DriverSticker = {
  key: string;
  directionLabel: "Dus" | "Întors";
  fromName: string;
  toName: string;
  fromCity: CityId;
  toCity: CityId;
  departures: StickerDeparture[];
  priceLabel: string;
  plate: string;
  referralCode: string;
};

type DriverRow = {
  plate: string | null;
  referral_code: string;
};

type RouteRow = {
  direction: string;
  weekdays: string;
  departs_at: string;
  price_ron: number;
  position: number;
  from_city: string;
  to_city: string;
};

type Group = {
  direction: "outbound" | "return";
  fromCity: CityId;
  toCity: CityId;
  lines: { time: string; days: string; priceRon: number }[];
};

/** Approved and pending directions only. Null when the driver id is unknown. */
export async function stickersForDriver(driverId: string): Promise<DriverSticker[] | null> {
  if (!isDriverId(driverId)) {
    return null;
  }
  const [driver] = await query(
    (sql) => sql<DriverRow[]>`
      SELECT plate, referral_code FROM drivers WHERE id = ${driverId}
    `,
  );
  if (!driver) {
    return null;
  }
  const routes = await query(
    (sql) => sql<RouteRow[]>`
      SELECT
        r.direction,
        COALESCE(dep.weekdays, r.weekdays) AS weekdays,
        COALESCE(dep.departs_at, r.departs_at) AS departs_at,
        COALESCE(dep.price_ron, r.price_ron) AS price_ron,
        COALESCE(dep.position, 0) AS position,
        origin.city_id AS from_city,
        dest.city_id AS to_city
      FROM driver_routes r
      LEFT JOIN driver_departures dep ON dep.route_id = r.id
      JOIN LATERAL (
        SELECT s.city_id
        FROM (
          SELECT ds.position, ds.stop_id
          FROM driver_departure_stops ds
          WHERE dep.id IS NOT NULL AND ds.departure_id = dep.id
          UNION ALL
          SELECT rs.position, rs.stop_id
          FROM driver_route_stops rs
          WHERE dep.id IS NULL AND rs.route_id = r.id
        ) ordered
        JOIN stops s ON s.id = ordered.stop_id
        ORDER BY ordered.position ASC
        LIMIT 1
      ) origin ON true
      JOIN LATERAL (
        SELECT s.city_id
        FROM (
          SELECT ds.position, ds.stop_id
          FROM driver_departure_stops ds
          WHERE dep.id IS NOT NULL AND ds.departure_id = dep.id
          UNION ALL
          SELECT rs.position, rs.stop_id
          FROM driver_route_stops rs
          WHERE dep.id IS NULL AND rs.route_id = r.id
        ) ordered
        JOIN stops s ON s.id = ordered.stop_id
        ORDER BY ordered.position DESC
        LIMIT 1
      ) dest ON true
      WHERE r.driver_id = ${driverId}
        AND r.status IN ('pending', 'approved')
      ORDER BY r.direction, position, departs_at
    `,
  );

  const groups = new Map<string, Group>();
  for (const route of routes) {
    if (!isCityId(route.from_city) || !isCityId(route.to_city) || route.from_city === route.to_city) {
      continue;
    }
    if (!TIME_PATTERN.test(route.departs_at)) {
      continue;
    }
    const days = parseDays(route.weekdays);
    const priceRon = Number(route.price_ron);
    if (days.length === 0 || !Number.isInteger(priceRon) || priceRon < 1) {
      continue;
    }
    const direction = route.direction === "return" ? "return" : "outbound";
    const key = `${direction}:${route.from_city}:${route.to_city}`;
    const group = groups.get(key) ?? {
      direction,
      fromCity: route.from_city,
      toCity: route.to_city,
      lines: [],
    };
    group.lines.push({
      time: route.departs_at,
      days: formatWeekdays(days),
      priceRon,
    });
    groups.set(key, group);
  }

  const plate = driver.plate?.trim() ?? "";
  return [...groups.values()]
    .sort((left, right) => {
      if (left.direction !== right.direction) {
        return left.direction === "outbound" ? -1 : 1;
      }
      return left.fromCity.localeCompare(right.fromCity) || left.toCity.localeCompare(right.toCity);
    })
    .map((group) => {
      const lines = group.lines.slice().sort((left, right) => left.time.localeCompare(right.time));
      let lowest = lines[0]?.priceRon ?? 0;
      for (const line of lines) {
        if (line.priceRon < lowest) {
          lowest = line.priceRon;
        }
      }
      return {
        key: `${group.direction}-${group.fromCity}-${group.toCity}`,
        directionLabel: group.direction === "return" ? "Întors" : "Dus",
        fromName: cityName(group.fromCity),
        toName: cityName(group.toCity),
        fromCity: group.fromCity,
        toCity: group.toCity,
        departures: lines.map((line) => ({ time: line.time, days: line.days })),
        priceLabel: `de la ${formatRon(lowest)}`,
        plate,
        referralCode: driver.referral_code,
      };
    });
}

export function riderSearchPath(from: CityId, to: CityId, referralCode: string): string {
  const params = new URLSearchParams({ from, to, ref: referralCode });
  return `/trips?${params.toString()}`;
}

function parseDays(value: string): number[] {
  const days: number[] = [];
  for (const part of value.split(",")) {
    const day = Number(part);
    if (!Number.isInteger(day) || day < 1 || day > 7 || days.includes(day)) {
      continue;
    }
    days.push(day);
  }
  return days;
}

import { cache } from "react";
import { searchDepartures } from "@/lib/departures";
import { SAMPLE_WINDOW_DAYS, resolveStopId, type StopId, type Trip } from "@/lib/catalog-shared";
import { addDays, todayInBucharest } from "@/lib/format";
import { type RoutePair } from "@/lib/places";

export type DepartureDay = {
  date: string;
  trips: Trip[];
};

/** Stops the catalog search understands. Null when either end is outside the corridor. */
export function corridorStops(pair: RoutePair): { from: StopId; to: StopId } | null {
  if (!pair.from.cityId || !pair.to.cityId) {
    return null;
  }
  const from = resolveStopId(pair.from.cityId);
  const to = resolveStopId(pair.to.cityId);
  if (!from || !to || from === to) {
    return null;
  }
  return { from, to };
}

/** Route pages are a public overview; booking goes through /trips. A short cache keeps 7 searches per view off the DB. */
const PAIR_CACHE_MS = 60_000;
const PAIR_CACHE_MAX = 64;
type PairCacheScope = typeof globalThis & {
  __drumBunPairCache?: Map<string, { at: number; trips: Promise<Trip[]> }>;
};

function pairCache(): Map<string, { at: number; trips: Promise<Trip[]> }> {
  const scope = globalThis as PairCacheScope;
  scope.__drumBunPairCache ??= new Map();
  return scope.__drumBunPairCache;
}

async function searchWeek(from: StopId, to: StopId, today: string): Promise<Trip[]> {
  const dates = Array.from({ length: SAMPLE_WINDOW_DAYS }, (_, index) => addDays(today, index));
  const first = await searchDepartures(from, to, dates[0], today);
  const rest = await Promise.all(
    dates.slice(1).map((date) => searchDepartures(from, to, date, today)),
  );
  return [first, ...rest].flat();
}

/** Upcoming SAMPLE and approved departures, via the same search the trip list uses. */
export const loadPairDepartures = cache(
  async (from: StopId, to: StopId, today = todayInBucharest()): Promise<Trip[]> => {
    const map = pairCache();
    const key = `${from}|${to}|${today}`;
    const now = Date.now();
    const hit = map.get(key);
    if (hit && now - hit.at < PAIR_CACHE_MS) {
      return hit.trips;
    }
    const trips = searchWeek(from, to, today);
    if (map.size >= PAIR_CACHE_MAX) {
      map.clear();
    }
    map.set(key, { at: now, trips });
    trips.catch(() => {
      if (map.get(key)?.trips === trips) {
        map.delete(key);
      }
    });
    return trips;
  },
);

export function groupDepartures(trips: readonly Trip[]): DepartureDay[] {
  const days: DepartureDay[] = [];
  for (const trip of trips) {
    const last = days[days.length - 1];
    if (!last || last.date !== trip.date) {
      days.push({ date: trip.date, trips: [trip] });
    } else {
      last.trips.push(trip);
    }
  }
  return days;
}

/** Wall-clock departure in Europe/Bucharest, with the offset in force that day. */
export function bucharestInstant(isoDate: string, time: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  const clock = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match || !clock) {
    return `${isoDate}T${time}:00+03:00`;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(clock[1]);
  const minute = Number(clock[2]);
  for (const offset of [3, 2]) {
    const utc = new Date(Date.UTC(year, month - 1, day, hour - offset, minute, 0));
    if (bucharestWall(utc) === `${isoDate}T${time}`) {
      return `${isoDate}T${time}:00+0${offset}:00`;
    }
  }
  return `${isoDate}T${time}:00+03:00`;
}

export function routeStructuredData(input: {
  origin: string;
  pair: RoutePair;
  trips: readonly Trip[];
}): Record<string, unknown> {
  const canonical = `${input.origin}/rute/${input.pair.slug}`;
  const label = `${input.pair.from.name} – ${input.pair.to.name}`;
  const graph: Record<string, unknown>[] = [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Drum Bun", item: `${input.origin}/` },
        { "@type": "ListItem", position: 2, name: "Rute", item: `${input.origin}/rute` },
        { "@type": "ListItem", position: 3, name: label, item: canonical },
      ],
    },
  ];
  if (input.trips.length > 0) {
    graph.push({
      "@type": "ItemList",
      name: `Microbuz ${label}`,
      itemListElement: input.trips.map((trip, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "BusTrip",
          name: `${trip.fromStopName} – ${trip.toStopName}`,
          departureBusStop: { "@type": "BusStation", name: trip.fromStopName },
          arrivalBusStop: { "@type": "BusStation", name: trip.toStopName },
          departureTime: bucharestInstant(trip.date, trip.departsAt),
          arrivalTime: bucharestInstant(trip.date, trip.arrivesAt),
          provider: { "@type": "Organization", name: trip.operator },
          offers: {
            "@type": "Offer",
            price: trip.priceRon,
            priceCurrency: "RON",
            url: `${input.origin}/trips/${trip.id}`,
          },
        },
      })),
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function bucharestWall(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Bucharest",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = pick("hour") === "24" ? "00" : pick("hour");
  return `${pick("year")}-${pick("month")}-${pick("day")}T${hour}:${pick("minute")}`;
}

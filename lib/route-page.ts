import { cache } from "react";
import { BRAND_NAME } from "@/lib/brand";
import { listPublicTripsInWindow, searchDepartures } from "@/lib/departures";
import { SAMPLE_WINDOW_DAYS, type Trip } from "@/lib/catalog-shared";
import { addDays, todayInBucharest } from "@/lib/format";
import { isCityId, pairByIds, type RoutePair } from "@/lib/places";
import { shownStops } from "@/lib/route-stops";
import { citySearchEnd, type SearchEnd } from "@/lib/trip-match";

export type DepartureDay = {
  date: string;
  trips: Trip[];
};

/** City ends for a route page. Every place pair can be searched. */
export function pairEnds(pair: RoutePair): { from: SearchEnd; to: SearchEnd } | null {
  const from = citySearchEnd(pair.from.id);
  const to = citySearchEnd(pair.to.id);
  if (!from || !to || from.cityId === to.cityId) {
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

async function searchWeek(from: SearchEnd, to: SearchEnd, today: string): Promise<Trip[]> {
  const dates = Array.from({ length: SAMPLE_WINDOW_DAYS }, (_, index) => addDays(today, index));
  const first = await searchDepartures(from, to, dates[0], today);
  const rest = await Promise.all(
    dates.slice(1).map((date) => searchDepartures(from, to, date, today)),
  );
  return [first, ...rest].flat();
}

/** Upcoming SAMPLE and approved departures, via the same search the trip list uses. */
export const loadPairDepartures = cache(
  async (from: SearchEnd, to: SearchEnd, today = todayInBucharest()): Promise<Trip[]> => {
    const map = pairCache();
    const key = `${from.cityId}|${to.cityId}|${today}`;
    const now = Date.now();
    const hit = map.get(key);
    if (hit && now - hit.at < PAIR_CACHE_MS) {
      return hit.trips;
    }
    const trips = servedPairKey(from.cityId, to.cityId, today).then((served) =>
      // Unserved pairs skip the 7 searches: one cached window query decides, so crawlers cannot load the DB per slug.
      served ? searchWeek(from, to, today) : [],
    );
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

type ServedCache = { at: number; pairs: RoutePair[] };

async function servedPairKey(fromId: string, toId: string, today: string): Promise<boolean> {
  const pairs = await listServedPairs(today);
  return pairs.some((pair) => pair.from.id === fromId && pair.to.id === toId);
}

function servedCache(): Map<string, ServedCache> {
  const scope = globalThis as typeof globalThis & { __drumBunServedPairs?: Map<string, ServedCache> };
  scope.__drumBunServedPairs ??= new Map();
  return scope.__drumBunServedPairs;
}

/**
 * Pairs with a public departure in the next 7 days.
 * Uses the same itinerary rules as search, and does not extend the horizon.
 */
export async function listServedPairs(today = todayInBucharest()): Promise<RoutePair[]> {
  const map = servedCache();
  const hit = map.get(today);
  if (hit && Date.now() - hit.at < PAIR_CACHE_MS) {
    return hit.pairs;
  }
  const trips = await listPublicTripsInWindow(today);
  const seen = new Set<string>();
  const pairs: RoutePair[] = [];
  for (const trip of trips) {
    const cities: string[] = [];
    for (const stop of shownStops(trip)) {
      if (!isCityId(stop.cityId)) {
        continue;
      }
      if (cities[cities.length - 1] !== stop.cityId) {
        cities.push(stop.cityId);
      }
    }
    for (let origin = 0; origin < cities.length; origin += 1) {
      for (let destination = origin + 1; destination < cities.length; destination += 1) {
        const fromId = cities[origin];
        const toId = cities[destination];
        if (!fromId || !toId) {
          continue;
        }
        const pair = pairByIds(fromId, toId);
        if (!pair || seen.has(pair.slug)) {
          continue;
        }
        seen.add(pair.slug);
        pairs.push(pair);
      }
    }
  }
  pairs.sort(
    (left, right) =>
      left.from.name.localeCompare(right.from.name, "ro") || left.to.name.localeCompare(right.to.name, "ro"),
  );
  map.set(today, { at: Date.now(), pairs });
  return pairs;
}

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
        { "@type": "ListItem", position: 1, name: BRAND_NAME, item: `${input.origin}/` },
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
            price: trip.segment?.priceRon ?? trip.priceRon,
            priceCurrency: "RON",
            url: trip.segment
              ? `${input.origin}/trips/${trip.id}?from=${encodeURIComponent(trip.segment.fromToken)}&to=${encodeURIComponent(trip.segment.toToken)}`
              : `${input.origin}/trips/${trip.id}`,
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

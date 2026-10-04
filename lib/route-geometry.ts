import { query } from "@/lib/db";
import { CORRIDOR_STOP_PINS } from "@/lib/ocazie";
import { after } from "next/server";
import { pathCacheKey, readCachedRoadPaths, roadCacheKey, warmRoadPath } from "@/lib/osm";
import { distanceMeters } from "@/lib/phone-position";
import { placeById } from "@/lib/places";
import { closestPointOnPath, locateOnPath, pathBounds, type LatLng, type PathBounds } from "@/lib/route-line";
import { shownStops } from "@/lib/route-stops";

const GEO_TTL_MS = 2 * 60 * 1000;
/** A cached driving line is used only when every stop sits on it. */
const PATH_FIT_METERS = 3_000;
const BOUNDS_PAD_METERS = 2_200;

export type GeoStop = {
  id: string;
  name: string;
  cityId: string;
  latitude: number;
  longitude: number;
  reviewStatus: string | null;
  createdByDriverId: string | null;
};

export type RouteGeometry = {
  path: LatLng[];
  bounds: PathBounds;
  stops: GeoStop[];
};

type TripShape = {
  id: string;
  fromStopId: string;
  toStopId: string;
  itinerary?: { id: string; name: string; cityId?: string }[] | null;
};

type PinRow = {
  id: string;
  name: string;
  city_id: string;
  latitude: number | null;
  longitude: number | null;
  review_status: string | null;
  created_by_driver_id: string | null;
};

type GeoCache = Map<string, { at: number; geometry: RouteGeometry }>;

function geoCache(): GeoCache {
  const scope = globalThis as typeof globalThis & { __drumBunGeo?: GeoCache };
  if (!scope.__drumBunGeo) {
    scope.__drumBunGeo = new Map();
  }
  return scope.__drumBunGeo;
}

export function boundsMiss(bounds: PathBounds, point: LatLng): boolean {
  return (
    point.latitude < bounds.south ||
    point.latitude > bounds.north ||
    point.longitude < bounds.west ||
    point.longitude > bounds.east
  );
}

/** Metres from the point to the line, or to the nearest stop when that is closer. */
export function passMeters(point: LatLng, geometry: RouteGeometry): number {
  let best = locateOnPath(point, geometry.path).distance;
  for (const stop of geometry.stops) {
    const distance = distanceMeters(point, stop);
    if (distance < best) {
      best = distance;
    }
  }
  return best;
}

export function closestOnRoute(point: LatLng, geometry: RouteGeometry): LatLng {
  return closestPointOnPath(point, geometry.path);
}

/**
 * Index of the stop the new point should follow.
 * The point is placed on the gap whose ends bracket it along the line.
 */
export function gapAfter(geometry: RouteGeometry, point: LatLng): number {
  const stops = geometry.stops;
  if (stops.length < 2) {
    return 0;
  }
  const along = closestPointOnPath(point, geometry.path).along;
  let gap = 0;
  for (let index = 0; index < stops.length - 1; index += 1) {
    const stop = stops[index];
    if (!stop) {
      continue;
    }
    if (locateOnPath(stop, geometry.path).along <= along + 1) {
      gap = index;
    }
  }
  return Math.min(gap, stops.length - 2);
}

/** Polylines for the trips already loaded for a search. Cached for a short while. */
export async function geometriesForTrips(trips: readonly TripShape[]): Promise<Map<string, RouteGeometry>> {
  const lists: { key: string; stops: { id: string; name: string; cityId: string }[] }[] = [];
  for (const trip of trips) {
    const stops = shownStops(trip);
    if (stops.length >= 2) {
      lists.push({ key: trip.id, stops });
    }
  }
  return geometriesForLists(lists);
}

export async function geometriesForLists(
  lists: readonly { key: string; stops: readonly { id: string; name: string; cityId: string }[] }[],
): Promise<Map<string, RouteGeometry>> {
  const result = new Map<string, RouteGeometry>();
  if (lists.length === 0) {
    return result;
  }
  const ids = new Set<string>();
  for (const list of lists) {
    for (const stop of list.stops) {
      ids.add(stop.id);
    }
  }
  const pins = await loadPins([...ids]);
  const pending: { key: string; stops: GeoStop[]; signature: string }[] = [];
  const cache = geoCache();
  const now = Date.now();
  for (const list of lists) {
    const stops = list.stops.flatMap((stop) => {
      const geo = geoStop(stop, pins.get(stop.id));
      return geo ? [geo] : [];
    });
    if (stops.length < 2) {
      continue;
    }
    const signature = stops.map((stop) => `${stop.id}@${stop.latitude.toFixed(4)},${stop.longitude.toFixed(4)}`).join("|");
    const hit = cache.get(signature);
    if (hit && now - hit.at < GEO_TTL_MS) {
      result.set(list.key, hit.geometry);
      continue;
    }
    pending.push({ key: list.key, stops, signature });
  }
  if (pending.length === 0) {
    return result;
  }
  const keys = pending.flatMap((item) => {
    const first = item.stops[0] as GeoStop;
    const last = item.stops[item.stops.length - 1] as GeoStop;
    return [roadCacheKey(first, last), pathCacheKey(first, last)];
  });
  const missingPairs: [GeoStop, GeoStop][] = [];
  let cached = new Map<string, LatLng[][]>();
  try {
    cached = await readCachedRoadPaths(keys);
  } catch {
    console.error("[geo] cache read failed");
  }
  for (const item of pending) {
    const first = item.stops[0];
    const last = item.stops[item.stops.length - 1];
    if (!first || !last) {
      continue;
    }
    const paths = [...(cached.get(roadCacheKey(first, last)) ?? []), ...(cached.get(pathCacheKey(first, last)) ?? [])];
    const geometry = buildGeometry(item.stops, paths);
    if (!geometry) {
      continue;
    }
    if (paths.length === 0) {
      // Straight lines between stops: cheap to rebuild, so not cached. Fetch the road line for next time.
      missingPairs.push([first, last]);
    } else {
      cache.set(item.signature, { at: now, geometry });
      trimCache(cache);
    }
    result.set(item.key, geometry);
  }
  scheduleRoadWarm(missingPairs);
  return result;
}

const WARM_RETRY_MS = 6 * 60 * 60 * 1000;
const WARM_PER_REQUEST = 3;

/** After the response, fetch OSRM lines for a few stop pairs that have none. One try per pair per 6 h per process. */
function scheduleRoadWarm(pairs: readonly [GeoStop, GeoStop][]): void {
  if (pairs.length === 0) {
    return;
  }
  const scope = globalThis as typeof globalThis & { __drumBunRoadWarm?: Map<string, number> };
  scope.__drumBunRoadWarm ??= new Map();
  const tried = scope.__drumBunRoadWarm;
  const now = Date.now();
  const picked: [GeoStop, GeoStop][] = [];
  for (const pair of pairs) {
    const key = pathCacheKey(pair[0], pair[1]);
    if (now - (tried.get(key) ?? 0) < WARM_RETRY_MS || picked.some((item) => pathCacheKey(item[0], item[1]) === key)) {
      continue;
    }
    tried.set(key, now);
    picked.push(pair);
    if (picked.length === WARM_PER_REQUEST) {
      break;
    }
  }
  if (tried.size > 500) {
    for (const key of [...tried.keys()].slice(0, 250)) {
      tried.delete(key);
    }
  }
  if (picked.length === 0) {
    return;
  }
  try {
    after(async () => {
      for (const [start, end] of picked) {
        try {
          await warmRoadPath(start, end);
        } catch {
          console.error("[geo] road warm failed");
        }
      }
    });
  } catch {
    // Outside a request (for example a build step): skip, the next search tries again.
  }
}

export function buildGeometry(stops: readonly GeoStop[], cachedPaths: readonly (readonly LatLng[])[]): RouteGeometry | null {
  if (stops.length < 2) {
    return null;
  }
  const straight = stops.map((stop) => ({ latitude: stop.latitude, longitude: stop.longitude }));
  const path = choosePath(stops, straight, cachedPaths);
  const bounds = paddedBounds(path, BOUNDS_PAD_METERS);
  if (!bounds) {
    return null;
  }
  return { path, bounds, stops: [...stops] };
}

function choosePath(
  stops: readonly GeoStop[],
  straight: LatLng[],
  cachedPaths: readonly (readonly LatLng[])[],
): LatLng[] {
  let best: LatLng[] | null = null;
  let bestMax = PATH_FIT_METERS;
  for (const path of cachedPaths) {
    if (path.length < 2) {
      continue;
    }
    let max = 0;
    for (const stop of stops) {
      const distance = locateOnPath(stop, path).distance;
      if (distance > max) {
        max = distance;
      }
    }
    if (max <= bestMax) {
      best = [...path];
      bestMax = max;
    }
  }
  return best ?? straight;
}

function paddedBounds(path: readonly LatLng[], padMeters: number): PathBounds | null {
  const raw = pathBounds([path], 0);
  if (!raw) {
    return null;
  }
  const mid = ((raw.south + raw.north) / 2) * (Math.PI / 180);
  const latPad = padMeters / 111_320;
  const lngPad = padMeters / (111_320 * Math.max(0.2, Math.cos(mid)));
  return {
    south: raw.south - latPad,
    north: raw.north + latPad,
    west: raw.west - lngPad,
    east: raw.east + lngPad,
  };
}

async function loadPins(ids: readonly string[]): Promise<Map<string, PinRow>> {
  const pins = new Map<string, PinRow>();
  if (ids.length === 0) {
    return pins;
  }
  try {
    const rows = await query(
      (sql) => sql<PinRow[]>`
        SELECT id, name, city_id, latitude, longitude, review_status, created_by_driver_id
        FROM stops
        WHERE id IN ${sql(ids)}
      `,
    );
    for (const row of rows) {
      pins.set(row.id, row);
    }
  } catch {
    console.error("[geo] stop pins failed");
  }
  return pins;
}

function geoStop(
  stop: { id: string; name: string; cityId: string },
  row: PinRow | undefined,
): GeoStop | null {
  const pin = pinFor(stop.id, stop.cityId, row?.latitude ?? null, row?.longitude ?? null);
  if (!pin) {
    return null;
  }
  return {
    id: stop.id,
    name: row?.name || stop.name,
    cityId: row?.city_id || stop.cityId,
    latitude: pin.latitude,
    longitude: pin.longitude,
    reviewStatus: row?.review_status ?? null,
    createdByDriverId: row?.created_by_driver_id ?? null,
  };
}

function pinFor(
  id: string,
  cityId: string,
  latitude: number | null,
  longitude: number | null,
): LatLng | null {
  if (latitude !== null && longitude !== null && Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return { latitude, longitude };
  }
  const corridor = CORRIDOR_STOP_PINS[id as keyof typeof CORRIDOR_STOP_PINS];
  if (corridor) {
    return corridor;
  }
  const place = placeById(cityId);
  if (place) {
    return { latitude: place.latitude, longitude: place.longitude };
  }
  return null;
}

function trimCache(cache: GeoCache): void {
  if (cache.size <= 200) {
    return;
  }
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (now - entry.at > GEO_TTL_MS) {
      cache.delete(key);
    }
  }
  while (cache.size > 200) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    cache.delete(oldest);
  }
}

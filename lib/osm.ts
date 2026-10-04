import { STOPS, anchorStopId } from "@/lib/catalog-shared";
import { isCityId, type CityId } from "@/lib/corridor";
import { query } from "@/lib/db";
import { distanceMeters, isLatitude, isLongitude } from "@/lib/phone-position";
import { LARGEST_PLACE_IDS, placeById } from "@/lib/places";
import { isInRomania } from "@/lib/romania";
import { locateOnPath, pathBounds, simplifyPath, type LatLng } from "@/lib/route-line";
import { cityForPin, pinPlace } from "@/lib/stop-place";
import { findSameStop, normalizeStopName, type NamedPin } from "@/lib/stop-name";

export const OSM_USER_AGENT = "DrumBun/0.1 (+https://drum-bun-swart.vercel.app)";

export const STATIONS_NOTICE =
  "Nu am putut încărca stațiile. Poți adăuga oprirea după nume și pin.";
export const ROADS_NOTICE =
  "Nu am putut încărca drumurile. Poți adăuga opririle după nume și pin.";
export const PLACES_NOTICE =
  "Nu am găsit localități pe acest drum. Poți adăuga opririle după nume și pin.";

const TIMEOUT_MS = 8_000;
/** Public Overpass servers can take 10-15 s under load. Queries ask for 18 s; the client gives up at 20 s. */
const OVERPASS_TIMEOUT_MS = 20_000;
/** Stop trying other servers after this, so a driver never waits a full minute. */
const OVERPASS_BUDGET_MS = 35_000;
const CACHE_MS = 7 * 24 * 60 * 60 * 1000;
const PACE_MS = 1_000;
const PLACE_METERS = 1_500;
const TERMINAL_SKIP_METERS = 400;
const MAX_PLACES = 12;
const MAX_STATIONS = 30;
const ROAD_MAX_KM = 800;
const ROAD_MAX_STRAIGHT_KM = 700;

export const ROAD_TOO_LONG_ERROR = "Drumul este prea lung. Alege două orașe mai apropiate.";

export type StationChoice = {
  name: string;
  latitude: number | null;
  longitude: number | null;
  stopId: string | null;
  /** Pending pickup of the driver who is looking. Other drivers never receive these rows. */
  pending?: boolean;
};

export type RoadPlace = {
  name: string;
  latitude: number;
  longitude: number;
};

export type RoadChoice = {
  id: string;
  title: string;
  detail: string;
  places: RoadPlace[];
  /** Driving minutes from OSRM. Older cache rows omit it and keep the time in `detail`. */
  minutes?: number;
  /** Simplified driving line. Older cache rows omit it. */
  path?: LatLng[];
};

type OsmPoint = {
  name: string;
  latitude: number;
  longitude: number;
};

type OsmState = {
  memory: Map<string, { at: number; payload: unknown }>;
  tails: Map<string, Promise<void>>;
};

function osmState(): OsmState {
  const scope = globalThis as typeof globalThis & { __drumBunOsm?: OsmState };
  if (!scope.__drumBunOsm) {
    scope.__drumBunOsm = { memory: new Map(), tails: new Map() };
  }
  return scope.__drumBunOsm;
}

export async function loadCityStations(
  cityId: string,
  driverId: string | null,
): Promise<{
  stations: StationChoice[];
  notice: string | null;
}> {
  if (!isCityId(cityId)) {
    return { stations: [], notice: STATIONS_NOTICE };
  }
  const stored = await readDbStations(cityId, driverId);
  let remote: OsmPoint[] = [];
  let notice: string | null = null;
  try {
    remote = await osmStations(cityId);
    if (remote.length === 0) {
      notice = STATIONS_NOTICE;
    }
  } catch {
    console.error("[osm] stations failed");
    notice = STATIONS_NOTICE;
  }
  const stations = mergeStations(stored, remote).slice(0, MAX_STATIONS);
  if (stations.length === 0) {
    notice = STATIONS_NOTICE;
  }
  return { stations, notice };
}

export async function loadRoadOptions(input: {
  startLatitude: number;
  startLongitude: number;
  endLatitude: number;
  endLongitude: number;
}): Promise<{ roads: RoadChoice[]; notice: string | null } | { error: string }> {
  const start = pin(input.startLatitude, input.startLongitude);
  const end = pin(input.endLatitude, input.endLongitude);
  if (!start || !end) {
    return { error: "Alege un loc din România." };
  }
  const startPlace = pinPlace(start.latitude, start.longitude);
  const endPlace = pinPlace(end.latitude, end.longitude);
  if (!startPlace.ok) {
    return { error: startPlace.error };
  }
  if (!endPlace.ok) {
    return { error: endPlace.error };
  }
  if (startPlace.cityId === endPlace.cityId) {
    return { error: "Alege orașe diferite." };
  }
  if (distanceMeters(start, end) / 1000 > ROAD_MAX_STRAIGHT_KM) {
    return { error: ROAD_TOO_LONG_ERROR };
  }
  const key = roadCacheKey(start, end);
  const cached = await readCached(key, isRoadList);
  if (cached) {
    return { roads: cached, notice: cached.some((road) => road.places.length > 0) ? null : PLACES_NOTICE };
  }
  let lines: DrawnRoad[] = [];
  try {
    lines = await driveRoutes(start, end);
  } catch {
    console.error("[osm] roads failed");
    return { roads: [], notice: ROADS_NOTICE };
  }
  if (lines.length === 0) {
    return { roads: [], notice: ROADS_NOTICE };
  }
  lines = lines.filter((line) => line.km <= ROAD_MAX_KM);
  if (lines.length === 0) {
    return { error: ROAD_TOO_LONG_ERROR };
  }
  let places: OsmPoint[] = [];
  let placesFailed = false;
  try {
    places = await placesNear(lines.map((line) => line.path));
  } catch {
    console.error("[osm] places failed");
    placesFailed = true;
  }
  const roads = lines.slice(0, 3).map((line, index) => toRoadChoice(line, index, places, start, end));
  // An empty village list is more likely a busy Overpass than a road with no villages. Do not keep it for 7 days.
  if (!placesFailed && roads.some((road) => road.places.length > 0)) {
    await writeCache(key, roads);
  }
  const notice = placesFailed || roads.every((road) => road.places.length === 0) ? PLACES_NOTICE : null;
  return { roads, notice };
}

async function osmStations(cityId: CityId): Promise<OsmPoint[]> {
  const key = `stations:${cityId}`;
  const cached = await readCached(key, isPointList);
  if (cached && cached.length > 0) {
    return cached;
  }
  const box = placeBox(cityId);
  if (!box) {
    return [];
  }
  const queryText = `[out:json][timeout:18];(node["amenity"="bus_station"](${box.south},${box.west},${box.north},${box.east});way["amenity"="bus_station"](${box.south},${box.west},${box.north},${box.east}););out center tags;`;
  const body = await overpass(queryText);
  const points = overpassPoints(body).filter(
    (point) => isInRomania(point.latitude, point.longitude) && cityForPin(point.latitude, point.longitude) === cityId,
  );
  if (points.length > 0) {
    await writeCache(key, points);
  }
  return points;
}

async function placesNear(paths: LatLng[][]): Promise<OsmPoint[]> {
  const bounds = pathBounds(paths, 0.03);
  if (!bounds) {
    return [];
  }
  const queryText = `[out:json][timeout:18];(node["place"="village"](${bounds.south},${bounds.west},${bounds.north},${bounds.east});node["place"="town"](${bounds.south},${bounds.west},${bounds.north},${bounds.east}););out body;`;
  return overpassPoints(await overpass(queryText)).filter(
    (point) => isInRomania(point.latitude, point.longitude) && cityForPin(point.latitude, point.longitude) !== null,
  );
}

type DrawnRoad = {
  path: LatLng[];
  km: number;
  minutes: number;
  label: string | null;
};

async function driveRoutes(start: LatLng, end: LatLng): Promise<DrawnRoad[]> {
  const url =
    `https://router.project-osrm.org/route/v1/driving/` +
    `${start.longitude},${start.latitude};${end.longitude},${end.latitude}` +
    `?alternatives=true&overview=full&geometries=geojson&steps=true`;
  const body = await getJson("osrm", url);
  if (!isRecord(body) || !Array.isArray(body.routes)) {
    return [];
  }
  const roads: DrawnRoad[] = [];
  for (const route of body.routes) {
    const drawn = readRoute(route);
    if (drawn) {
      roads.push(drawn);
    }
    if (roads.length === 3) {
      break;
    }
  }
  return roads;
}

function readRoute(value: unknown): DrawnRoad | null {
  if (!isRecord(value) || typeof value.distance !== "number" || typeof value.duration !== "number") {
    return null;
  }
  const geometry = value.geometry;
  if (!isRecord(geometry) || !Array.isArray(geometry.coordinates)) {
    return null;
  }
  const path: LatLng[] = [];
  for (const pair of geometry.coordinates) {
    if (!Array.isArray(pair) || pair.length < 2) {
      continue;
    }
    const longitude = pair[0];
    const latitude = pair[1];
    if (typeof latitude !== "number" || typeof longitude !== "number") {
      continue;
    }
    if (!isLatitude(latitude) || !isLongitude(longitude)) {
      continue;
    }
    path.push({ latitude, longitude });
  }
  if (path.length < 2) {
    return null;
  }
  return {
    path,
    km: Math.max(1, Math.round(value.distance / 1000)),
    minutes: Math.max(1, Math.round(value.duration / 60)),
    label: dominantLabel(value.legs),
  };
}

function dominantLabel(legs: unknown): string | null {
  if (!Array.isArray(legs)) {
    return null;
  }
  let best: { label: string; distance: number } | null = null;
  for (const leg of legs) {
    if (!isRecord(leg) || !Array.isArray(leg.steps)) {
      continue;
    }
    for (const step of leg.steps) {
      if (!isRecord(step)) {
        continue;
      }
      const label = stepLabel(step);
      const distance = typeof step.distance === "number" ? step.distance : 0;
      if (!label || distance < 500) {
        continue;
      }
      if (!best || distance > best.distance) {
        best = { label, distance };
      }
    }
  }
  return best?.label ?? null;
}

function stepLabel(step: Record<string, unknown>): string | null {
  if (typeof step.ref === "string") {
    const ref = step.ref.split(";")[0]?.trim() ?? "";
    if (ref.length >= 2 && ref.length <= 12) {
      return ref;
    }
  }
  if (typeof step.name === "string") {
    const name = step.name.trim();
    if (name.length >= 2 && name.length <= 40) {
      return name;
    }
  }
  return null;
}

function toRoadChoice(
  line: DrawnRoad,
  index: number,
  places: readonly OsmPoint[],
  start: LatLng,
  end: LatLng,
): RoadChoice {
  const ranked: { place: RoadPlace; along: number; distance: number }[] = [];
  const seen = new Set<string>();
  for (const place of places) {
    const nameKey = normalizeStopName(place.name);
    if (!nameKey || seen.has(nameKey)) {
      continue;
    }
    if (distanceMetersSafe(place, start) <= TERMINAL_SKIP_METERS || distanceMetersSafe(place, end) <= TERMINAL_SKIP_METERS) {
      continue;
    }
    const located = locateOnPath(place, line.path);
    if (located.distance > PLACE_METERS) {
      continue;
    }
    seen.add(nameKey);
    ranked.push({
      place: { name: place.name, latitude: place.latitude, longitude: place.longitude },
      along: located.along,
      distance: located.distance,
    });
  }
  ranked.sort((left, right) => left.along - right.along || left.distance - right.distance);
  const title = line.label ? `Drumul ${index + 1} · ${line.label}` : `Drumul ${index + 1}`;
  return {
    id: `road-${index}`,
    title,
    detail: formatTravel(line.km, line.minutes),
    places: ranked.slice(0, MAX_PLACES).map((item) => item.place),
    minutes: line.minutes,
    path: simplifyPath(line.path),
  };
}

/** Minutes already stored for this pair. Does not call OSRM. */
export async function cachedDrivingMinutes(start: LatLng, end: LatLng): Promise<number | null> {
  const cached = await readCached(roadCacheKey(start, end), isRoadList);
  const road = cached?.[0];
  if (!road) {
    return null;
  }
  if (typeof road.minutes === "number" && road.minutes > 0) {
    return Math.round(road.minutes);
  }
  return minutesFromDetail(road.detail);
}

export function minutesFromDetail(detail: string): number | null {
  const time = detail.includes("·") ? (detail.split("·")[1] ?? detail) : detail;
  const hours = /(\d+)\s*h/.exec(time);
  const mins = /(\d+)\s*min/.exec(time);
  if (!hours && !mins) {
    return null;
  }
  const total = (hours ? Number(hours[1]) * 60 : 0) + (mins ? Number(mins[1]) : 0);
  return total > 0 ? total : null;
}

function placeRadiusKm(cityId: string): number {
  if (cityId === "bucharest") {
    return 14;
  }
  if (cityId === "ciorani") {
    return 2.5;
  }
  if ((LARGEST_PLACE_IDS as readonly string[]).includes(cityId)) {
    return 8;
  }
  return 5;
}

function placeBox(cityId: string): { south: number; west: number; north: number; east: number } | null {
  const place = placeById(cityId);
  if (!place) {
    return null;
  }
  const radius = placeRadiusKm(cityId);
  const latPad = radius / 111;
  const cosine = Math.cos((place.latitude * Math.PI) / 180);
  const lngPad = radius / (111 * Math.max(0.2, cosine));
  return {
    south: place.latitude - latPad,
    north: place.latitude + latPad,
    west: place.longitude - lngPad,
    east: place.longitude + lngPad,
  };
}

function formatTravel(km: number, minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const time = hours > 0 ? (mins > 0 ? `${hours} h ${mins} min` : `${hours} h`) : `${mins} min`;
  return `${km} km · ${time}`;
}

function distanceMetersSafe(from: LatLng, to: LatLng): number {
  return locateOnPath(from, [to]).distance;
}

async function readDbStations(cityId: CityId, driverId: string | null): Promise<StationChoice[]> {
  const rows = await query(
    (sql) => sql<
      {
        id: string;
        name: string;
        latitude: number | null;
        longitude: number | null;
        review_status: string | null;
        created_by_driver_id: string | null;
      }[]
    >`
      SELECT s.id, s.name, s.latitude, s.longitude, s.review_status, s.created_by_driver_id
      FROM stops s
      WHERE s.city_id = ${cityId}
        AND (
          s.review_status IS NULL
          OR s.review_status = 'approved'
          OR (s.review_status = 'pending' AND s.created_by_driver_id = ${driverId})
        )
        AND (
          s.id = ${anchorStopId(cityId)}
          OR s.id IN ${sql(STOPS.map((stop) => stop.id))}
          OR s.review_status = 'approved'
          OR (s.review_status = 'pending' AND s.created_by_driver_id = ${driverId})
          OR EXISTS (
            SELECT 1 FROM driver_departure_stops ds
            WHERE ds.stop_id = s.id
              AND (
                ds.position = 0
                OR ds.position = (
                  SELECT max(x.position) FROM driver_departure_stops x WHERE x.departure_id = ds.departure_id
                )
              )
          )
        )
      ORDER BY s.name
      LIMIT 40
    `,
  );
  return rows.map((row) => ({
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    stopId: row.id,
    pending: row.review_status === "pending" && row.created_by_driver_id === driverId,
  }));
}

function mergeStations(stored: readonly StationChoice[], remote: readonly OsmPoint[]): StationChoice[] {
  const merged = [...stored];
  const pins: NamedPin[] = stored.map((station) => ({
    id: station.stopId ?? station.name,
    name: station.name,
    nameKey: normalizeStopName(station.name),
    latitude: station.latitude,
    longitude: station.longitude,
  }));
  for (const point of remote) {
    const same = findSameStop(pins, {
      nameKey: normalizeStopName(point.name),
      latitude: point.latitude,
      longitude: point.longitude,
    });
    if (same) {
      continue;
    }
    merged.push({
      name: point.name,
      latitude: point.latitude,
      longitude: point.longitude,
      stopId: null,
    });
    pins.push({
      id: point.name,
      name: point.name,
      nameKey: normalizeStopName(point.name),
      latitude: point.latitude,
      longitude: point.longitude,
    });
  }
  return merged.sort((left, right) => left.name.localeCompare(right.name, "ro"));
}

function overpassPoints(body: unknown): OsmPoint[] {
  if (!isRecord(body) || !Array.isArray(body.elements)) {
    return [];
  }
  const points: OsmPoint[] = [];
  const seen = new Set<string>();
  for (const element of body.elements) {
    const point = readElement(element);
    if (!point) {
      continue;
    }
    const key = normalizeStopName(point.name);
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    points.push(point);
  }
  return points;
}

function readElement(value: unknown): OsmPoint | null {
  if (!isRecord(value)) {
    return null;
  }
  const tags = isRecord(value.tags) ? value.tags : null;
  const rawName = tags && (typeof tags["name:ro"] === "string" ? tags["name:ro"] : tags.name);
  const name = typeof rawName === "string" ? rawName.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 60) {
    return null;
  }
  const center = isRecord(value.center) ? value.center : null;
  const latitude = typeof value.lat === "number" ? value.lat : center && typeof center.lat === "number" ? center.lat : null;
  const longitude = typeof value.lon === "number" ? value.lon : center && typeof center.lon === "number" ? center.lon : null;
  if (latitude === null || longitude === null || !isLatitude(latitude) || !isLongitude(longitude)) {
    return null;
  }
  return { name, latitude, longitude };
}

// The main public instance first. One retry on a second public instance when the first is busy or slow.
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
] as const;

async function overpass(queryText: string): Promise<unknown> {
  let lastError: unknown = null;
  const started = Date.now();
  for (const endpoint of OVERPASS_ENDPOINTS) {
    if (Date.now() - started > OVERPASS_BUDGET_MS) {
      break;
    }
    try {
      return await overpassAt(endpoint, queryText);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("overpass");
}

async function overpassAt(endpoint: string, queryText: string): Promise<unknown> {
  return withPace("overpass", async () => {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "User-Agent": OSM_USER_AGENT,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body: `data=${encodeURIComponent(queryText)}`,
      signal: AbortSignal.timeout(OVERPASS_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error("overpass");
    }
    return response.json() as Promise<unknown>;
  });
}

async function getJson(service: string, url: string): Promise<unknown> {
  return withPace(service, async () => {
    const response = await fetch(url, {
      headers: {
        "User-Agent": OSM_USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(service);
    }
    return response.json() as Promise<unknown>;
  });
}

function withPace<T>(service: string, run: () => Promise<T>): Promise<T> {
  const state = osmState();
  const previous = state.tails.get(service) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  state.tails.set(service, gate);
  return previous.then(async () => {
    const lastKey = `last:${service}`;
    const last = state.memory.get(lastKey)?.at ?? 0;
    const wait = last + PACE_MS - Date.now();
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    state.memory.set(lastKey, { at: Date.now(), payload: null });
    try {
      return await run();
    } finally {
      release();
    }
  });
}

async function readCached<T>(key: string, parse: (value: unknown) => T | null): Promise<T | null> {
  const memory = osmState().memory.get(key);
  if (memory && Date.now() - memory.at < CACHE_MS) {
    const parsed = parse(memory.payload);
    if (parsed) {
      return parsed;
    }
  }
  try {
    const rows = await query(
      (sql) => sql<{ payload: unknown }[]>`
        SELECT payload
        FROM osm_cache
        WHERE cache_key = ${key}
          AND fetched_at > now() - interval '7 days'
      `,
    );
    const parsed = rows[0] ? parse(rows[0].payload) : null;
    if (parsed) {
      osmState().memory.set(key, { at: Date.now(), payload: parsed });
    }
    return parsed;
  } catch {
    console.error("[osm] cache read failed");
    return null;
  }
}

const MAX_MEMORY_ENTRIES = 300;

async function writeCache(key: string, payload: OsmPoint[] | RoadChoice[]): Promise<void> {
  const memory = osmState().memory;
  if (memory.size >= MAX_MEMORY_ENTRIES) {
    for (const old of [...memory.keys()].filter((name) => !name.startsWith("last:")).slice(0, 100)) {
      memory.delete(old);
    }
  }
  memory.set(key, { at: Date.now(), payload });
  try {
    await query(
      (sql) => sql`
        INSERT INTO osm_cache (cache_key, payload, fetched_at)
        VALUES (${key}, ${sql.json(payload)}, now())
        ON CONFLICT (cache_key) DO UPDATE
        SET payload = EXCLUDED.payload, fetched_at = now()
      `,
    );
  } catch {
    console.error("[osm] cache write failed");
  }
}

/**
 * Geometry-only key for a stop pair, used by village matching. Kept apart from "route:" so the
 * onboarding road list (which also needs villages from Overpass) keeps its own caching rules.
 */
export function pathCacheKey(start: LatLng, end: LatLng): string {
  return roadCacheKey(start, end).replace(/^route:/, "path:");
}

/**
 * Store the OSRM driving line for one stop pair (no Overpass). Runs off the request path,
 * on demand, paced like every OSRM call here, and cached 7 days. Does nothing when already stored.
 */
export async function warmRoadPath(start: LatLng, end: LatLng): Promise<void> {
  if (distanceMeters(start, end) / 1000 > ROAD_MAX_STRAIGHT_KM) {
    return;
  }
  const key = pathCacheKey(start, end);
  if (await readCached(key, isRoadList)) {
    return;
  }
  const lines = (await driveRoutes(start, end)).filter((line) => line.km <= ROAD_MAX_KM);
  if (lines.length === 0) {
    return;
  }
  await writeCache(key, lines.slice(0, 3).map((line, index) => toRoadChoice(line, index, [], start, end)));
}

/** Cache key for one pin pair. Four decimal places, same string the route cache already writes. */
export function roadCacheKey(start: LatLng, end: LatLng): string {
  const part = (point: LatLng) => `${point.latitude.toFixed(4)},${point.longitude.toFixed(4)}`;
  return `route:${part(start)}:${part(end)}`;
}

function metersFromRoadDetail(detail: string): number | null {
  const km = /(\d+)\s*km/.exec(detail);
  if (!km) {
    return null;
  }
  const value = Number(km[1]);
  return value > 0 ? value * 1000 : null;
}

/**
 * Road metres already stored for these pairs. Does not call OSRM.
 * A pair missing from the 7-day cache is omitted; the caller uses straight-line distance.
 */
export async function cachedRoadMeters(
  pairs: readonly { start: LatLng; end: LatLng }[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (pairs.length === 0) {
    return result;
  }
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const pair of pairs) {
    const key = roadCacheKey(pair.start, pair.end);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const memory = osmState().memory.get(key);
    if (memory && Date.now() - memory.at < CACHE_MS) {
      const meters = metersFromCachedRoads(memory.payload);
      if (meters) {
        result.set(key, meters);
        continue;
      }
    }
    missing.push(key);
  }
  if (missing.length === 0) {
    return result;
  }
  try {
    const rows = await query(
      (sql) => sql<{ cache_key: string; payload: unknown }[]>`
        SELECT cache_key, payload
        FROM osm_cache
        WHERE cache_key IN ${sql(missing)}
          AND fetched_at > now() - interval '7 days'
      `,
    );
    for (const row of rows) {
      const meters = metersFromCachedRoads(row.payload);
      if (!meters) {
        continue;
      }
      result.set(row.cache_key, meters);
      const roads = isRoadList(row.payload);
      if (roads) {
        osmState().memory.set(row.cache_key, { at: Date.now(), payload: roads });
      }
    }
  } catch {
    console.error("[osm] cache read failed");
  }
  return result;
}

function metersFromCachedRoads(payload: unknown): number | null {
  const roads = isRoadList(payload);
  const detail = roads?.[0]?.detail;
  return detail ? metersFromRoadDetail(detail) : null;
}

function pin(latitude: number, longitude: number): LatLng | null {
  if (!isLatitude(latitude) || !isLongitude(longitude)) {
    return null;
  }
  return { latitude, longitude };
}

function isPointList(value: unknown): OsmPoint[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const points: OsmPoint[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.name !== "string" || typeof item.latitude !== "number" || typeof item.longitude !== "number") {
      return null;
    }
    points.push({ name: item.name, latitude: item.latitude, longitude: item.longitude });
  }
  return points;
}

function isRoadList(value: unknown): RoadChoice[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const roads: RoadChoice[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.title !== "string" || typeof item.detail !== "string") {
      return null;
    }
    const places = isPointList(item.places);
    if (!places) {
      return null;
    }
    const minutes = typeof item.minutes === "number" && item.minutes > 0 ? Math.round(item.minutes) : minutesFromDetail(item.detail);
    const path = readCachedPath(item.path);
    roads.push({
      id: item.id,
      title: item.title,
      detail: item.detail,
      places,
      ...(minutes ? { minutes } : {}),
      ...(path ? { path } : {}),
    });
  }
  return roads;
}

function readCachedPath(value: unknown): LatLng[] | null {
  if (!Array.isArray(value) || value.length < 2) {
    return null;
  }
  const path: LatLng[] = [];
  for (const point of value) {
    if (!isRecord(point) || typeof point.latitude !== "number" || typeof point.longitude !== "number") {
      return null;
    }
    if (!isLatitude(point.latitude) || !isLongitude(point.longitude)) {
      return null;
    }
    path.push({ latitude: point.latitude, longitude: point.longitude });
  }
  return path.length >= 2 ? path : null;
}

/**
 * Driving lines already stored for these pin pairs. Does not call OSRM.
 * A pair with no stored line is omitted; the caller draws straight segments.
 */
export async function readCachedRoadPaths(keys: readonly string[]): Promise<Map<string, LatLng[][]>> {
  const result = new Map<string, LatLng[][]>();
  if (keys.length === 0) {
    return result;
  }
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const memory = osmState().memory.get(key);
    if (memory && Date.now() - memory.at < CACHE_MS) {
      const paths = pathsFromRoads(memory.payload);
      if (paths.length > 0) {
        result.set(key, paths);
      }
      continue;
    }
    missing.push(key);
  }
  if (missing.length === 0) {
    return result;
  }
  try {
    const rows = await query(
      (sql) => sql<{ cache_key: string; payload: unknown }[]>`
        SELECT cache_key, payload
        FROM osm_cache
        WHERE cache_key IN ${sql(missing)}
          AND fetched_at > now() - interval '7 days'
      `,
    );
    for (const row of rows) {
      const roads = isRoadList(row.payload);
      if (!roads) {
        continue;
      }
      osmState().memory.set(row.cache_key, { at: Date.now(), payload: roads });
      const paths = pathsFromRoads(roads);
      if (paths.length > 0) {
        result.set(row.cache_key, paths);
      }
    }
  } catch {
    console.error("[osm] cache read failed");
  }
  return result;
}

function pathsFromRoads(payload: unknown): LatLng[][] {
  if (!Array.isArray(payload)) {
    return [];
  }
  const paths: LatLng[][] = [];
  for (const item of payload) {
    if (!isRecord(item)) {
      continue;
    }
    const path = readCachedPath(item.path);
    if (path) {
      paths.push(path);
    }
  }
  return paths;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

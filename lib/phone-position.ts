export const POSITION_INTERVAL_MS = 15_000;

/** The rider page asks for the latest fix this often. */
export const POSITION_POLL_MS = 10_000;

/** A move this large is sent at once instead of waiting for the 15-second tick. */
export const POSITION_MOVE_METERS = 25;

/** A fix is fresh through the end of this window, and stale after it. */
export const FRESH_POSITION_MS = 2 * 60 * 1000;

const FUTURE_SKEW_MS = 15_000;
/** The map view snaps to this grid so it stays still while the marker moves. */
const MAP_GRID_DEGREES = 0.004;
const HALF_SPAN_DEGREES = 0.006;
const EARTH_RADIUS_M = 6_371_000;

export const POSITION_NOT_RUNNING_ERROR = "Cursa nu este în curs.";

/** A posted fix may sit this far ahead of the server clock. */
export const GPS_RECORDED_FUTURE_MS = 5 * 60 * 1000;

/** A posted fix may be this old. Older points are rejected. */
export const GPS_RECORDED_PAST_MS = 24 * 60 * 60 * 1000;

const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export type PhonePosition = {
  tripId: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
};

export type PhoneFix = {
  latitude: number;
  longitude: number;
  recordedAt: string;
};

export function isLatitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isLongitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180;
}

/** ISO time inside the accepted window: 5 minutes ahead, 24 hours behind. */
export function isGpsRecordedAt(value: unknown, now = Date.now()): value is string {
  if (typeof value !== "string" || !ISO_INSTANT.test(value)) {
    return false;
  }
  const recorded = Date.parse(value);
  if (!Number.isFinite(recorded) || !Number.isFinite(now)) {
    return false;
  }
  if (recorded - now > GPS_RECORDED_FUTURE_MS) {
    return false;
  }
  if (now - recorded > GPS_RECORDED_PAST_MS) {
    return false;
  }
  return true;
}

export type GpsPostPoint = {
  latitude: number;
  longitude: number;
  recordedAt: string;
};

/**
 * Optional online-endpoint body. No lat/lng/recordedAt means no point.
 * Any of those fields present requires all three to be valid.
 */
export function parseOptionalGpsPost(
  body: unknown,
  now = Date.now(),
): { ok: true; point: GpsPostPoint | null } | { ok: false } {
  if (!isPlainObject(body)) {
    return { ok: false };
  }
  const hasLat = Object.prototype.hasOwnProperty.call(body, "lat");
  const hasLng = Object.prototype.hasOwnProperty.call(body, "lng");
  const hasTime = Object.prototype.hasOwnProperty.call(body, "recordedAt");
  if (!hasLat && !hasLng && !hasTime) {
    return { ok: true, point: null };
  }
  if (!hasLat || !hasLng || !hasTime) {
    return { ok: false };
  }
  const { lat, lng, recordedAt } = body;
  if (!isLatitude(lat) || !isLongitude(lng) || !isGpsRecordedAt(recordedAt, now)) {
    return { ok: false };
  }
  return { ok: true, point: { latitude: lat, longitude: lng, recordedAt } };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFreshPosition(recordedAt: string, now: number): boolean {
  const age = ageMs(recordedAt, now);
  return age !== null && age >= -FUTURE_SKEW_MS && age <= FRESH_POSITION_MS;
}

export function updatedAgoLabel(recordedAt: string, now: number): string {
  const age = ageMs(recordedAt, now);
  const minutes = age === null ? 0 : Math.floor(age / 60_000);
  if (minutes <= 0) {
    return "Actualizat acum mai puțin de 1 minut";
  }
  if (minutes === 1) {
    return "Actualizat acum 1 minut";
  }
  return `Actualizat acum ${minutes} minute`;
}

/**
 * Official OpenStreetMap embed. No API key.
 * The view is centered on a grid cell, not on the fix, so the marker visibly moves as the bus moves.
 * The fix stays at most half a cell from the center, well inside the view.
 */
export type MapBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

/** Same box the OpenStreetMap embed draws, so a tap on that iframe maps back to a pin. */
export function openStreetMapEmbedBounds(latitude: number, longitude: number): MapBounds {
  const lat = roundCoordinate(latitude);
  const lon = roundCoordinate(longitude);
  const centerLat = Math.round(lat / MAP_GRID_DEGREES) * MAP_GRID_DEGREES;
  const centerLon = Math.round(lon / MAP_GRID_DEGREES) * MAP_GRID_DEGREES;
  return {
    south: centerLat - HALF_SPAN_DEGREES,
    west: centerLon - HALF_SPAN_DEGREES,
    north: centerLat + HALF_SPAN_DEGREES,
    east: centerLon + HALF_SPAN_DEGREES,
  };
}

/** Romania, used when a map has no route, stop, or pin yet. */
export const ROMANIA_MAP_BOUNDS: MapBounds = {
  south: 43.6,
  west: 20.2,
  north: 48.3,
  east: 29.8,
};

export function openStreetMapEmbedUrl(latitude: number, longitude: number): string {
  const bounds = openStreetMapEmbedBounds(latitude, longitude);
  return openStreetMapBoundsUrl(bounds, { latitude, longitude });
}

/** Embed a box. A marker is drawn only when a pin or a live fix exists. */
export function openStreetMapBoundsUrl(
  bounds: MapBounds,
  marker?: { latitude: number; longitude: number } | null,
): string {
  const bbox = [bounds.west, bounds.south, bounds.east, bounds.north].map((value) => value.toFixed(6)).join(",");
  const markerQuery = marker
    ? `&marker=${roundCoordinate(marker.latitude).toFixed(6)},${roundCoordinate(marker.longitude).toFixed(6)}`
    : "";
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik${markerQuery}`;
}

/** Box around several points, with a small pad so a two-stop route is not a single pixel. */
export function boundsAround(
  points: readonly { latitude: number; longitude: number }[],
  padDegrees = 0.12,
): MapBounds {
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const point of points) {
    south = Math.min(south, point.latitude);
    north = Math.max(north, point.latitude);
    west = Math.min(west, point.longitude);
    east = Math.max(east, point.longitude);
  }
  if (north - south < 0.08) {
    const mid = (north + south) / 2;
    south = mid - 0.04;
    north = mid + 0.04;
  }
  if (east - west < 0.08) {
    const mid = (east + west) / 2;
    west = mid - 0.04;
    east = mid + 0.04;
  }
  return {
    south: south - padDegrees,
    north: north + padDegrees,
    west: west - padDegrees,
    east: east + padDegrees,
  };
}

/** Great-circle distance between two fixes, in meters. */
export function distanceMeters(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function roundCoordinate(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function currentInstant(): number {
  return Date.now();
}

function ageMs(recordedAt: string, now: number): number | null {
  const recorded = Date.parse(recordedAt);
  if (!Number.isFinite(recorded) || !Number.isFinite(now)) {
    return null;
  }
  return now - recorded;
}

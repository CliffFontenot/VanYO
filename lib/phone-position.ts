export const POSITION_INTERVAL_MS = 15_000;

/** A fix is fresh through the end of this window, and stale after it. */
export const FRESH_POSITION_MS = 2 * 60 * 1000;

const FUTURE_SKEW_MS = 15_000;
const HALF_SPAN_DEGREES = 0.01;

export const POSITION_NOT_RUNNING_ERROR = "Cursa nu este în curs.";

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

/** Official OpenStreetMap embed. No API key. The marker sits on the fix. */
export function openStreetMapEmbedUrl(latitude: number, longitude: number): string {
  const lat = roundCoordinate(latitude);
  const lon = roundCoordinate(longitude);
  const bbox = [
    (lon - HALF_SPAN_DEGREES).toFixed(6),
    (lat - HALF_SPAN_DEGREES).toFixed(6),
    (lon + HALF_SPAN_DEGREES).toFixed(6),
    (lat + HALF_SPAN_DEGREES).toFixed(6),
  ].join(",");
  const marker = `${lat.toFixed(6)},${lon.toFixed(6)}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${marker}`;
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

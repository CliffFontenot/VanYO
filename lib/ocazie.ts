import { isLatitude, isLongitude, roundCoordinate } from "@/lib/phone-position";
import { STOPS, type CatalogStopId } from "@/lib/trips";

/** Public WGS84 positions of the corridor stops, in route order. */
export const CORRIDOR_STOP_PINS: Record<CatalogStopId, { latitude: number; longitude: number }> = {
  "bucharest-militari": { latitude: 44.4345, longitude: 26.0188 },
  "ploiesti-gara-de-sud": { latitude: 44.9233, longitude: 26.0167 },
  sinaia: { latitude: 45.3494, longitude: 25.5514 },
};

const EARTH_RADIUS_KM = 6371;
/** Band around the stop-to-stop line. Towns on DN1 sit inside it. */
export const CORRIDOR_NEAR_KM = 20;

export const OCASIE_NAME_LIMIT = 60;
export const OCASIE_NOTE_LIMIT = 240;
export const OCASIE_HEADCOUNT_MAX = 8;

export const OCASIE_STATUSES = ["open", "accepted"] as const;
export type OcasieStatus = (typeof OCASIE_STATUSES)[number];

export const OCASIE_STATUS_LABEL = {
  open: "Deschisă",
  accepted: "Acceptată",
} as const satisfies Record<OcasieStatus, string>;

export const OCASIE_PIN_SOURCES = ["phone", "corridor"] as const;
export type OcasiePinSource = (typeof OCASIE_PIN_SOURCES)[number];

export type Ocasie = {
  id: string;
  name: string;
  headcount: number;
  note: string;
  latitude: number;
  longitude: number;
  pinSource: OcasiePinSource;
  status: OcasieStatus;
  acceptedTripId: string | null;
  ignoredTripIds: string[];
  createdAt: string;
};

export type CorridorPoint = {
  id: CatalogStopId;
  name: string;
  latitude: number;
  longitude: number;
};

const OCASIE_ID_PATTERN =
  /^ocazie-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isOcasieId(value: string): boolean {
  return OCASIE_ID_PATTERN.test(value);
}

export function isOcasieStatus(value: string): value is OcasieStatus {
  return (OCASIE_STATUSES as readonly string[]).includes(value);
}

export function isOcasiePinSource(value: string): value is OcasiePinSource {
  return (OCASIE_PIN_SOURCES as readonly string[]).includes(value);
}

export function corridorPoints(): CorridorPoint[] {
  return STOPS.map((stop) => {
    const pin = CORRIDOR_STOP_PINS[stop.id];
    return {
      id: stop.id,
      name: stop.name,
      latitude: pin.latitude,
      longitude: pin.longitude,
    };
  });
}

/** Midpoint of the first corridor leg, used when the phone denies location. */
export function corridorFallbackPin(): { latitude: number; longitude: number } {
  const [from, to] = corridorPoints();
  return {
    latitude: roundCoordinate((from.latitude + to.latitude) / 2),
    longitude: roundCoordinate((from.longitude + to.longitude) / 2),
  };
}

export function pinSourceLabel(source: OcasiePinSource): string {
  if (source === "phone") {
    return "Pin de pe telefon";
  }
  const [from, to] = corridorPoints();
  return `Pin între ${from.name} și ${to.name}`;
}

export function nearestLegLabel(latitude: number, longitude: number): string {
  const points = corridorPoints();
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < points.length - 1; index += 1) {
    const distance = distanceToSegmentKm(latitude, longitude, points[index], points[index + 1]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  const start = points[best];
  const end = points[best + 1];
  if (!start || !end) {
    return "";
  }
  return `${start.name} – ${end.name}`;
}

export function isNearCorridor(latitude: number, longitude: number): boolean {
  return distanceToCorridorKm(latitude, longitude) <= CORRIDOR_NEAR_KM;
}

export function cleanOcasieName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > OCASIE_NAME_LIMIT) {
    return null;
  }
  return name;
}

export function cleanOcasieNote(value: string): string | null {
  const note = value.trim().replace(/\s+/g, " ");
  if (!note || note.length > OCASIE_NOTE_LIMIT) {
    return null;
  }
  return note;
}

export function parseHeadcount(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1 || count > OCASIE_HEADCOUNT_MAX) {
    return null;
  }
  return count;
}

export function acceptedTripName(trip: {
  operator: string;
  fromStopName: string;
  toStopName: string;
  departsAt: string;
}): string {
  return `${trip.operator}, ${trip.fromStopName} → ${trip.toStopName}, ${trip.departsAt}`;
}

export function openOcasiiForTrip(requests: readonly Ocasie[], tripId: string): Ocasie[] {
  return requests
    .filter(
      (request) =>
        request.status === "open" &&
        !request.ignoredTripIds.includes(tripId) &&
        isNearCorridor(request.latitude, request.longitude),
    )
    .slice()
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export function acceptedOcasiiForTrip(requests: readonly Ocasie[], tripId: string): Ocasie[] {
  return requests
    .filter((request) => request.status === "accepted" && request.acceptedTripId === tripId)
    .slice()
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

export function isStoredCoordinate(latitude: unknown, longitude: unknown): boolean {
  return isLatitude(latitude) && isLongitude(longitude);
}

export function roundStoredPin(
  latitude: number,
  longitude: number,
): { latitude: number; longitude: number } | null {
  if (!isLatitude(latitude) || !isLongitude(longitude)) {
    return null;
  }
  return {
    latitude: roundCoordinate(latitude),
    longitude: roundCoordinate(longitude),
  };
}

function distanceToCorridorKm(latitude: number, longitude: number): number {
  const points = corridorPoints();
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (!start || !end) {
      continue;
    }
    best = Math.min(best, distanceToSegmentKm(latitude, longitude, start, end));
  }
  return best;
}

function distanceToSegmentKm(
  latitude: number,
  longitude: number,
  start: { latitude: number; longitude: number },
  end: { latitude: number; longitude: number },
): number {
  const origin = start.latitude;
  const point = project(latitude, longitude, origin);
  const from = project(start.latitude, start.longitude, origin);
  const to = project(end.latitude, end.longitude, origin);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return Math.hypot(point.x - from.x, point.y - from.y);
  }
  const raw = ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared;
  const t = Math.min(1, Math.max(0, raw));
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
}

function project(latitude: number, longitude: number, originLatitude: number): { x: number; y: number } {
  const radians = Math.PI / 180;
  const lat0 = originLatitude * radians;
  return {
    x: EARTH_RADIUS_KM * longitude * radians * Math.cos(lat0),
    y: EARTH_RADIUS_KM * latitude * radians,
  };
}

import { distanceMeters } from "@/lib/phone-position";

/** Stops this close, or with the same normalized name, are the same stop. */
export const SAME_STOP_METERS = 150;

/** A new pickup reuses a stop only when the name matches and the pin is this close. */
export const SAME_PICKUP_METERS = 40;

const PICKUP_NAME = /^[A-Za-zĂÂÎȘȚăâîșțŞşŢţ0-9 .,'()/\-]+$/;

const MARKS: Record<string, string> = {
  ă: "a",
  â: "a",
  î: "i",
  ș: "s",
  ş: "s",
  ț: "t",
  ţ: "t",
};

/** Lowercase, without diacritics, for duplicate names. */
export function normalizeStopName(value: string): string {
  const lower = value.trim().toLocaleLowerCase("ro-RO");
  const folded = Array.from(lower, (char) => MARKS[char] ?? char).join("");
  const stripped = folded.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return stripped.replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function cleanStopName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) {
    return null;
  }
  if (!normalizeStopName(name)) {
    return null;
  }
  return name;
}

/** Driver pickup name: 3–60 characters, Romanian letters, digits, and a short punctuation set. */
export function cleanPickupName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 3 || name.length > 60 || !PICKUP_NAME.test(name)) {
    return null;
  }
  if (!normalizeStopName(name)) {
    return null;
  }
  return name;
}

export type NamedPin = {
  id: string;
  name: string;
  nameKey: string | null;
  latitude: number | null;
  longitude: number | null;
};

/** Name match wins. Otherwise the closest stop inside 150 meters. */
export function findSameStop(
  stops: readonly NamedPin[],
  input: { nameKey: string; latitude: number; longitude: number },
): NamedPin | null {
  const byName = stops.find((stop) => (stop.nameKey ?? normalizeStopName(stop.name)) === input.nameKey);
  if (byName) {
    return byName;
  }
  let best: NamedPin | null = null;
  let bestDistance = SAME_STOP_METERS;
  for (const stop of stops) {
    if (stop.latitude === null || stop.longitude === null) {
      continue;
    }
    const distance = distanceMeters(
      { latitude: stop.latitude, longitude: stop.longitude },
      { latitude: input.latitude, longitude: input.longitude },
    );
    if (distance <= SAME_STOP_METERS && (best === null || distance < bestDistance)) {
      best = stop;
      bestDistance = distance;
    }
  }
  return best;
}

/** Same normalized name and within 40 meters. A matching name farther away is a different stop. */
export function findSamePickup(
  stops: readonly NamedPin[],
  input: { nameKey: string; latitude: number; longitude: number },
): NamedPin | null {
  if (!input.nameKey) {
    return null;
  }
  let best: NamedPin | null = null;
  let bestDistance = SAME_PICKUP_METERS;
  for (const stop of stops) {
    if ((stop.nameKey ?? normalizeStopName(stop.name)) !== input.nameKey) {
      continue;
    }
    if (stop.latitude === null || stop.longitude === null) {
      continue;
    }
    const distance = distanceMeters(
      { latitude: stop.latitude, longitude: stop.longitude },
      { latitude: input.latitude, longitude: input.longitude },
    );
    if (distance <= SAME_PICKUP_METERS && (best === null || distance < bestDistance)) {
      best = stop;
      bestDistance = distance;
    }
  }
  return best;
}

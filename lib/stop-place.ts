import { isCityId, PLACES, type CityId } from "@/lib/places";
import { distanceMeters, isLatitude, isLongitude } from "@/lib/phone-position";
import { isInRomania } from "@/lib/romania";

/** A pin farther than this from every place is not a stop we can file. */
export const NEAREST_PLACE_METERS = 60_000;

export const OUTSIDE_ROMANIA_ERROR = "Alege un loc din România.";
export const FAR_FROM_PLACE_ERROR = "Alege un loc mai aproape de un oraș din România.";

export type PinPlace =
  | { ok: true; cityId: CityId }
  | { ok: false; error: string };

/** Nearest place inside Romania, within a distance a village between county seats still fits. */
export function pinPlace(latitude: number, longitude: number): PinPlace {
  if (!isLatitude(latitude) || !isLongitude(longitude) || !isInRomania(latitude, longitude)) {
    return { ok: false, error: OUTSIDE_ROMANIA_ERROR };
  }
  let bestId: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  const pin = { latitude, longitude };
  for (const place of PLACES) {
    const distance = distanceMeters(pin, place);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestId = place.id;
    }
  }
  if (!bestId || !isCityId(bestId) || bestDistance > NEAREST_PLACE_METERS) {
    return { ok: false, error: FAR_FROM_PLACE_ERROR };
  }
  return { ok: true, cityId: bestId };
}

export function cityForPin(latitude: number, longitude: number): CityId | null {
  const found = pinPlace(latitude, longitude);
  return found.ok ? found.cityId : null;
}

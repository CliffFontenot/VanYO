import { isCityId, type CityId } from "@/lib/corridor";
import { corridorPoints, isNearCorridor } from "@/lib/ocazie";
import { distanceMeters, isLatitude, isLongitude } from "@/lib/phone-position";
import { STOPS } from "@/lib/catalog-shared";

/** Nearest corridor city, only when the pin sits on the Bucharest–Ploiești–Sinaia band. */
export function cityForPin(latitude: number, longitude: number): CityId | null {
  if (!isLatitude(latitude) || !isLongitude(longitude) || !isNearCorridor(latitude, longitude)) {
    return null;
  }
  let bestId: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const point of corridorPoints()) {
    const distance = distanceMeters(point, { latitude, longitude });
    if (distance < bestDistance) {
      bestDistance = distance;
      bestId = point.id;
    }
  }
  const cityId = STOPS.find((stop) => stop.id === bestId)?.cityId;
  return cityId && isCityId(cityId) ? cityId : null;
}

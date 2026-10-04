import { clampDuration, corridorDurationMinutes, type StopId } from "@/lib/catalog-shared";
import { cachedDrivingMinutes } from "@/lib/osm";

type Pin = { latitude: number; longitude: number };

/**
 * OSRM minutes already stored for this road, clamped into the accepted range.
 * Without a cache hit, the corridor midpoint or the distance estimate.
 */
export async function plannedDurationMinutes(
  from: StopId,
  to: StopId,
  start: Pin | null,
  end: Pin | null,
): Promise<number | null> {
  const fallback = corridorDurationMinutes(from, to);
  if (!start || !end) {
    return fallback;
  }
  const cached = await cachedDrivingMinutes(start, end);
  if (cached === null) {
    return fallback;
  }
  return clampDuration(from, to, cached) ?? fallback;
}

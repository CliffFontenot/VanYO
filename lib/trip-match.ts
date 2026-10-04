import { placeById } from "@/lib/places";
import { shownStops, type ListedStop } from "@/lib/route-stops";

/** A rider search end: a place, a station, or one locality from the OSM list. */
export type SearchEnd = {
  kind: "city" | "stop" | "locality";
  cityId: string;
  stopId: string | null;
  label: string;
  localityId?: string;
  latitude?: number;
  longitude?: number;
};

export function citySearchEnd(cityId: string): SearchEnd | null {
  const place = placeById(cityId);
  if (!place) {
    return null;
  }
  return { kind: "city", cityId: place.id, stopId: null, label: place.name };
}

export function searchToken(end: SearchEnd): string {
  if (end.kind === "locality" && end.localityId) {
    return end.localityId;
  }
  return end.kind === "stop" && end.stopId ? end.stopId : end.cityId;
}

export function tripStops(trip: {
  fromStopId: string;
  toStopId: string;
  itinerary?: { id: string; name: string; cityId?: string }[] | null;
}): ListedStop[] {
  return shownStops(trip);
}

/**
 * First stop that matches `from`, then the next stop that matches `to`.
 * Null when the pair is not on the ordered itinerary.
 */
export function segmentStopIds(
  stops: readonly { id: string; cityId: string }[],
  from: SearchEnd,
  to: SearchEnd,
): { fromStopId: string; toStopId: string } | null {
  let start = -1;
  for (let index = 0; index < stops.length; index += 1) {
    const stop = stops[index];
    if (stop && endMatches(stop, from)) {
      start = index;
      break;
    }
  }
  const origin = start >= 0 ? stops[start] : undefined;
  if (!origin) {
    return null;
  }
  for (let index = start + 1; index < stops.length; index += 1) {
    const stop = stops[index];
    if (stop && endMatches(stop, to)) {
      return { fromStopId: origin.id, toStopId: stop.id };
    }
  }
  return null;
}

/** True when `from` appears on the ordered itinerary and `to` appears later. */
export function itineraryCovers(
  stops: readonly { id: string; cityId: string }[],
  from: SearchEnd,
  to: SearchEnd,
): boolean {
  return segmentStopIds(stops, from, to) !== null;
}

function endMatches(stop: { id: string; cityId: string }, end: SearchEnd): boolean {
  if (end.kind === "stop" && end.stopId) {
    return stop.id === end.stopId;
  }
  return stop.cityId === end.cityId;
}

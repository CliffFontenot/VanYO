import { placeById } from "@/lib/places";
import { shownStops, type ListedStop } from "@/lib/route-stops";

/** A rider search end: a whole place, or one station or village. */
export type SearchEnd = {
  kind: "city" | "stop";
  cityId: string;
  stopId: string | null;
  label: string;
};

export function citySearchEnd(cityId: string): SearchEnd | null {
  const place = placeById(cityId);
  if (!place) {
    return null;
  }
  return { kind: "city", cityId: place.id, stopId: null, label: place.name };
}

export function searchToken(end: SearchEnd): string {
  return end.kind === "stop" && end.stopId ? end.stopId : end.cityId;
}

export function tripStops(trip: {
  fromStopId: string;
  toStopId: string;
  itinerary?: { id: string; name: string; cityId?: string }[] | null;
}): ListedStop[] {
  return shownStops(trip);
}

/** True when `from` appears on the ordered itinerary and `to` appears later. */
export function itineraryCovers(
  stops: readonly { id: string; cityId: string }[],
  from: SearchEnd,
  to: SearchEnd,
): boolean {
  let start = -1;
  for (let index = 0; index < stops.length; index += 1) {
    const stop = stops[index];
    if (stop && endMatches(stop, from)) {
      start = index;
      break;
    }
  }
  if (start < 0) {
    return false;
  }
  for (let index = start + 1; index < stops.length; index += 1) {
    const stop = stops[index];
    if (stop && endMatches(stop, to)) {
      return true;
    }
  }
  return false;
}

function endMatches(stop: { id: string; cityId: string }, end: SearchEnd): boolean {
  if (end.kind === "stop" && end.stopId) {
    return stop.id === end.stopId;
  }
  return stop.cityId === end.cityId;
}

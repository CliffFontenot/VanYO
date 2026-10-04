import type { RunCode } from "@/lib/run";
import { knownStop, STOPS, type StopId } from "@/lib/trips";

export type ListedStop = {
  id: string;
  name: string;
  cityId: string;
};

/**
 * Phone GPS does not move the stop. Until the trip is marked În curs, the next stop is the origin.
 * În curs advances one stop. Finalizată has no next stop.
 */
export function nextStop(
  from: StopId,
  to: StopId,
  run: RunCode | null,
): { finished: true } | { finished: false; stopName: string } {
  if (run === "finished") {
    return { finished: true };
  }
  const stops = routeStops(from, to);
  if (stops.length === 0) {
    return { finished: true };
  }
  const stop = run === "in-progress" ? (stops[1] ?? stops[0]) : stops[0];
  return { finished: false, stopName: stop.name };
}

/** Stops where a rider can board: the route except the destination. */
export function boardingStops(from: StopId, to: StopId): ListedStop[] {
  const stops = routeStops(from, to);
  return stops.slice(0, -1);
}

/** Driver itinerary when the trip has one, otherwise the stops between the cities. */
export function shownStops(trip: {
  fromStopId: StopId;
  toStopId: StopId;
  itinerary?: { id: string; name: string; cityId?: string }[] | null;
}): ListedStop[] {
  if (trip.itinerary && trip.itinerary.length >= 2) {
    return trip.itinerary.map((stop) => ({
      id: stop.id,
      name: stop.name,
      cityId: stop.cityId ?? "",
    }));
  }
  return routeStops(trip.fromStopId, trip.toStopId);
}

export function nextListedStop(
  stops: readonly { name: string }[],
  run: RunCode | null,
): { finished: true } | { finished: false; stopName: string } {
  if (run === "finished" || stops.length === 0) {
    return { finished: true };
  }
  const stop = run === "in-progress" ? (stops[1] ?? stops[0]) : stops[0];
  return stop ? { finished: false, stopName: stop.name } : { finished: true };
}

/**
 * Corridor pairs keep the catalog stops between them, including Ploiești on București–Sinaia.
 * Any other pair is just the two endpoints. Nothing is invented in between.
 */
export function routeStops(from: StopId, to: StopId): ListedStop[] {
  const fromIndex = STOPS.findIndex((stop) => stop.id === from);
  const toIndex = STOPS.findIndex((stop) => stop.id === to);
  if (fromIndex >= 0 && toIndex >= 0 && fromIndex !== toIndex) {
    const step = fromIndex < toIndex ? 1 : -1;
    const stops: ListedStop[] = [];
    for (let index = fromIndex; index !== toIndex + step; index += step) {
      const stop = STOPS[index];
      if (stop) {
        stops.push({ id: stop.id, name: stop.name, cityId: stop.cityId });
      }
    }
    return stops;
  }
  const origin = knownStop(from);
  const destination = knownStop(to);
  if (!origin || !destination || origin.id === destination.id) {
    return [];
  }
  return [
    { id: origin.id, name: origin.name, cityId: origin.cityId },
    { id: destination.id, name: destination.name, cityId: destination.cityId },
  ];
}

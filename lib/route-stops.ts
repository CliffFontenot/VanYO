import type { RunCode } from "@/lib/run";
import { STOPS, type Stop, type StopId } from "@/lib/trips";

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
export function boardingStops(from: StopId, to: StopId): Stop[] {
  const stops = routeStops(from, to);
  return stops.slice(0, -1);
}

/** Driver itinerary when the trip has one, otherwise the corridor stops between the cities. */
export function shownStops(trip: {
  fromStopId: StopId;
  toStopId: StopId;
  itinerary?: { id: string; name: string }[] | null;
}): { id: string; name: string }[] {
  if (trip.itinerary && trip.itinerary.length >= 2) {
    return trip.itinerary;
  }
  return routeStops(trip.fromStopId, trip.toStopId).map((stop) => ({
    id: stop.id,
    name: stop.name,
  }));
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

export function routeStops(from: StopId, to: StopId): Stop[] {
  const fromIndex = STOPS.findIndex((stop) => stop.id === from);
  const toIndex = STOPS.findIndex((stop) => stop.id === to);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) {
    return [];
  }
  const step = fromIndex < toIndex ? 1 : -1;
  const stops: Stop[] = [];
  for (let index = fromIndex; index !== toIndex + step; index += step) {
    const stop = STOPS[index];
    if (stop) {
      stops.push(stop);
    }
  }
  return stops;
}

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

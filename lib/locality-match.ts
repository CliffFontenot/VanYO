import { LOCALITY_PASS_METERS, localityNearLabel, type Locality } from "@/lib/localities";
import { distanceMeters } from "@/lib/phone-position";
import {
  boundsMiss,
  buildGeometry,
  closestOnRoute,
  gapAfter,
  geometriesForTrips,
  passMeters,
  type GeoStop,
  type RouteGeometry,
} from "@/lib/route-geometry";
import { readCachedRoadPaths, pathCacheKey, roadCacheKey } from "@/lib/osm";
import type { SearchEnd } from "@/lib/trip-match";

export const DEMAND_STOP_METERS = 500;
export const SERVED_METERS = 1_000;

export type LegMatch = {
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  note: string;
};

type PointEnd = {
  latitude: number;
  longitude: number;
  name: string;
};

/**
 * Board and alight stops when at least one end is a locality.
 * The route must pass within 2 km. The stops stay in trip order.
 */
export function matchLocalityLeg(geometry: RouteGeometry, from: SearchEnd, to: SearchEnd): LegMatch | null {
  const fromPoint = pointOf(from);
  const toPoint = pointOf(to);
  if (!fromPoint && !toPoint) {
    return null;
  }
  if (fromPoint && (boundsMiss(geometry.bounds, fromPoint) || passMeters(fromPoint, geometry) > LOCALITY_PASS_METERS)) {
    return null;
  }
  if (toPoint && (boundsMiss(geometry.bounds, toPoint) || passMeters(toPoint, geometry) > LOCALITY_PASS_METERS)) {
    return null;
  }
  const stops = geometry.stops;
  let board = -1;
  let alight = -1;
  if (fromPoint && toPoint) {
    board = nearestIndex(stops, fromPoint, (index) => index < stops.length - 1);
    alight = board >= 0 ? nearestIndex(stops, toPoint, (index) => index > board) : -1;
    if (alight < 0) {
      alight = nearestIndex(stops, toPoint, (index) => index > 0);
      board = alight >= 0 ? nearestIndex(stops, fromPoint, (index) => index < alight) : -1;
    }
  } else if (fromPoint) {
    alight = firstMatch(stops, to, 1);
    board = alight >= 0 ? nearestIndex(stops, fromPoint, (index) => index < alight) : -1;
  } else if (toPoint) {
    board = firstMatch(stops, from, 0);
    alight = board >= 0 ? nearestIndex(stops, toPoint, (index) => index > board) : -1;
  }
  if (board < 0 || alight < 0 || board >= alight) {
    return null;
  }
  const origin = stops[board];
  const destination = stops[alight];
  if (!origin || !destination) {
    return null;
  }
  const notes: string[] = [];
  if (fromPoint) {
    notes.push(approachLine(passMeters(fromPoint, geometry), fromPoint.name, origin.name, "urci"));
  }
  if (toPoint) {
    notes.push(approachLine(passMeters(toPoint, geometry), toPoint.name, destination.name, "cobori"));
  }
  return {
    fromStopId: origin.id,
    toStopId: destination.id,
    fromName: origin.name,
    toName: destination.name,
    note: notes.join(" "),
  };
}

/** True when an approved stop, or this driver's own stop, is within 500 m. */
export function stopAlreadyServes(geometry: RouteGeometry, point: PointEnd, driverId: string): boolean {
  for (const stop of geometry.stops) {
    if (distanceMeters(point, stop) > DEMAND_STOP_METERS) {
      continue;
    }
    if (stop.reviewStatus === "rejected") {
      continue;
    }
    if (stop.reviewStatus === null || stop.reviewStatus === "approved") {
      return true;
    }
    if (stop.createdByDriverId === driverId) {
      return true;
    }
  }
  return false;
}

export async function prefillPickup(
  stops: readonly { id: string; name: string; latitude: number | null; longitude: number | null; cityId?: string }[],
  locality: Locality,
): Promise<{ name: string; latitude: number; longitude: number; afterPosition: number } | null> {
  const geos: GeoStop[] = [];
  for (const stop of stops) {
    if (stop.latitude === null || stop.longitude === null) {
      continue;
    }
    geos.push({
      id: stop.id,
      name: stop.name,
      cityId: stop.cityId ?? "",
      latitude: stop.latitude,
      longitude: stop.longitude,
      reviewStatus: null,
      createdByDriverId: null,
    });
  }
  if (geos.length < 2) {
    return null;
  }
  const first = geos[0];
  const last = geos[geos.length - 1];
  if (!first || !last) {
    return null;
  }
  let paths: LatLngList[] = [];
  try {
    const keys = [roadCacheKey(first, last), pathCacheKey(first, last)];
    const cached = await readCachedRoadPaths(keys);
    paths = keys.flatMap((key) => cached.get(key) ?? []);
  } catch {
    console.error("[geo] cache read failed");
  }
  const geometry = buildGeometry(geos, paths);
  if (!geometry) {
    return null;
  }
  const point = { latitude: locality.latitude, longitude: locality.longitude };
  if (passMeters(point, geometry) > 3_000) {
    return null;
  }
  const pin = closestOnRoute(point, geometry);
  return {
    name: locality.name,
    latitude: round6(pin.latitude),
    longitude: round6(pin.longitude),
    afterPosition: gapAfter(geometry, point),
  };
}

export async function legForListedTrip(
  trip: {
    id: string;
    fromStopId: string;
    toStopId: string;
    itinerary?: { id: string; name: string; cityId?: string }[] | null;
  },
  from: SearchEnd,
  to: SearchEnd,
): Promise<LegMatch | null> {
  const geometries = await geometriesForTrips([trip]);
  const geometry = geometries.get(trip.id);
  if (!geometry) {
    return null;
  }
  return matchLocalityLeg(geometry, from, to);
}

type LatLngList = readonly { latitude: number; longitude: number }[];

function pointOf(end: SearchEnd): PointEnd | null {
  if (end.kind !== "locality" || end.latitude == null || end.longitude == null) {
    return null;
  }
  return { latitude: end.latitude, longitude: end.longitude, name: end.label.split(",")[0]?.trim() || end.label };
}

function firstMatch(stops: readonly GeoStop[], end: SearchEnd, start: number): number {
  for (let index = start; index < stops.length; index += 1) {
    const stop = stops[index];
    if (stop && matches(stop, end)) {
      return index;
    }
  }
  return -1;
}

function matches(stop: GeoStop, end: SearchEnd): boolean {
  if (end.kind === "stop" && end.stopId) {
    return stop.id === end.stopId;
  }
  if (end.kind === "city") {
    return stop.cityId === end.cityId;
  }
  return false;
}

function nearestIndex(
  stops: readonly GeoStop[],
  point: PointEnd,
  allow: (index: number) => boolean,
): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < stops.length; index += 1) {
    if (!allow(index)) {
      continue;
    }
    const stop = stops[index];
    if (!stop) {
      continue;
    }
    const distance = distanceMeters(point, stop);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

function approachLine(meters: number, localityName: string, stopName: string, verb: "urci" | "cobori"): string {
  return `Trece la ${localityNearLabel(meters)} de ${localityName}; ${verb} la ${stopName}`;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

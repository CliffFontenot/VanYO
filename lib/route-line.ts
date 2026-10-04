import { distanceMeters } from "@/lib/phone-position";

export type LatLng = { latitude: number; longitude: number };

export type PathBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

/** How far the point sits from the path, and how far along the path the closest point is. */
export function locateOnPath(
  point: LatLng,
  path: readonly LatLng[],
): { distance: number; along: number } {
  if (path.length === 0) {
    return { distance: Number.POSITIVE_INFINITY, along: 0 };
  }
  const first = path[0];
  if (!first || path.length === 1) {
    return { distance: first ? distanceMeters(point, first) : Number.POSITIVE_INFINITY, along: 0 };
  }
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestAlong = 0;
  let walked = 0;
  for (let index = 0; index < path.length - 1; index += 1) {
    const start = path[index];
    const end = path[index + 1];
    if (!start || !end) {
      continue;
    }
    const segment = distanceMeters(start, end);
    const projection = project(point, start, end, segment);
    if (projection.distance < bestDistance) {
      bestDistance = projection.distance;
      bestAlong = walked + projection.along;
    }
    walked += segment;
  }
  return { distance: bestDistance, along: bestAlong };
}

export function pathBounds(paths: readonly (readonly LatLng[])[], padDegrees: number): PathBounds | null {
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  let seen = false;
  for (const path of paths) {
    for (const point of path) {
      seen = true;
      south = Math.min(south, point.latitude);
      north = Math.max(north, point.latitude);
      west = Math.min(west, point.longitude);
      east = Math.max(east, point.longitude);
    }
  }
  if (!seen) {
    return null;
  }
  return {
    south: south - padDegrees,
    west: west - padDegrees,
    north: north + padDegrees,
    east: east + padDegrees,
  };
}

function project(
  point: LatLng,
  start: LatLng,
  end: LatLng,
  segment: number,
): { distance: number; along: number } {
  if (segment < 1) {
    return { distance: distanceMeters(point, start), along: 0 };
  }
  const meanLat = ((start.latitude + end.latitude) / 2) * (Math.PI / 180);
  const kx = Math.cos(meanLat);
  const ax = (end.longitude - start.longitude) * kx;
  const ay = end.latitude - start.latitude;
  const bx = (point.longitude - start.longitude) * kx;
  const by = point.latitude - start.latitude;
  const denom = ax * ax + ay * ay;
  const raw = denom === 0 ? 0 : (bx * ax + by * ay) / denom;
  const t = Math.min(1, Math.max(0, raw));
  const closest = {
    latitude: start.latitude + (end.latitude - start.latitude) * t,
    longitude: start.longitude + (end.longitude - start.longitude) * t,
  };
  return { distance: distanceMeters(point, closest), along: segment * t };
}

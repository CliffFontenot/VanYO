import { createHash, randomBytes } from "node:crypto";
import { after } from "next/server";
import { query, transaction, type Tx } from "@/lib/db";
import { isDriverId } from "@/lib/drive-pin";
import { isLocalityId, LOCALITY_PASS_METERS, localityById, type Locality } from "@/lib/localities";
import { stopAlreadyServes } from "@/lib/locality-match";
import { notifyDriverDemand } from "@/lib/push";
import { boundsMiss, geometriesForLists, passMeters, type RouteGeometry } from "@/lib/route-geometry";

const SALT_NAME = "demand-ip-salt";

type SaltScope = typeof globalThis & { __drumBunDemandSalt?: Promise<string> };

type Shape = {
  departureId: string;
  driverId: string;
  stops: { id: string; name: string; cityId: string }[];
};

type Hit = {
  driverId: string;
  departureId: string;
  localityId: string;
  name: string;
  meters: number;
};

/**
 * Count a rider against departures that pass a locality without stopping there.
 * Runs after the response. The hash is salted SHA-256. The address is not stored.
 */
export function scheduleLocalityDemand(input: {
  localityIds: readonly string[];
  ip: string;
  day: string;
}): void {
  const localityIds = [...new Set(input.localityIds.filter((id) => isLocalityId(id) && localityById(id)))];
  if (localityIds.length === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(input.day)) {
    return;
  }
  const ip = input.ip.slice(0, 80);
  const day = input.day;
  after(() => {
    return recordLocalityDemand(localityIds, ip, day).catch(() => {
      console.error("[demand] record failed");
    });
  });
}

async function recordLocalityDemand(localityIds: readonly string[], ip: string, day: string): Promise<void> {
  const localities = localityIds.flatMap((id) => {
    const locality = localityById(id);
    return locality ? [locality] : [];
  });
  if (localities.length === 0) {
    return;
  }
  const shapes = await loadApprovedShapes();
  if (shapes.length === 0) {
    return;
  }
  const geometries = await geometriesForLists(
    shapes.map((shape) => ({ key: shape.departureId, stops: shape.stops })),
  );
  const hits = collectHits(localities, shapes, geometries);
  if (hits.length === 0) {
    return;
  }
  const hash = createHash("sha256").update(`${await demandSalt()}:${ip}`).digest("hex");
  const pending = await transaction((tx) => saveHits(tx, hits, hash, day));
  for (const item of pending) {
    await notifyDriverDemand(item);
  }
}

function collectHits(
  localities: readonly Locality[],
  shapes: readonly Shape[],
  geometries: Map<string, RouteGeometry>,
): Hit[] {
  const hits: Hit[] = [];
  for (const locality of localities) {
    const point = { latitude: locality.latitude, longitude: locality.longitude, name: locality.name };
    for (const shape of shapes) {
      const geometry = geometries.get(shape.departureId);
      if (!geometry || boundsMiss(geometry.bounds, point)) {
        continue;
      }
      const meters = passMeters(point, geometry);
      if (meters > LOCALITY_PASS_METERS || stopAlreadyServes(geometry, point, shape.driverId)) {
        continue;
      }
      hits.push({
        driverId: shape.driverId,
        departureId: shape.departureId,
        localityId: locality.id,
        name: locality.name,
        meters,
      });
    }
  }
  return hits;
}

async function saveHits(
  tx: Tx,
  hits: readonly Hit[],
  hash: string,
  day: string,
): Promise<{ driverId: string; localityName: string; count: number; departureId: string; localityId: string }[]> {
  for (const hit of hits) {
    await tx`
      INSERT INTO locality_demand (
        driver_id, departure_id, locality_id, service_day, rider_hash, created_at
      ) VALUES (
        ${hit.driverId}, ${hit.departureId}, ${hit.localityId}, ${day}, ${hash}, now()
      )
      ON CONFLICT DO NOTHING
    `;
  }
  const best = new Map<string, Hit>();
  for (const hit of hits) {
    const key = `${hit.driverId}\t${hit.localityId}`;
    const current = best.get(key);
    if (!current || hit.meters < current.meters) {
      best.set(key, hit);
    }
  }
  const pending: { driverId: string; localityName: string; count: number; departureId: string; localityId: string }[] = [];
  for (const hit of best.values()) {
    const [count] = await tx<{ n: number }[]>`
      SELECT count(DISTINCT rider_hash)::int AS n
      FROM locality_demand
      WHERE driver_id = ${hit.driverId}
        AND locality_id = ${hit.localityId}
        AND service_day = ${day}
    `;
    const riders = count?.n ?? 0;
    if (riders < 1) {
      continue;
    }
    const claim = `driver:${hit.driverId}:${hit.localityId}:${day}`;
    if (claim.length > 160) {
      continue;
    }
    const claimed = await tx<{ claim_key: string }[]>`
      INSERT INTO push_claims (claim_key, created_at)
      VALUES (${claim}, now())
      ON CONFLICT (claim_key) DO NOTHING
      RETURNING claim_key
    `;
    if (claimed.length === 0) {
      continue;
    }
    pending.push({
      driverId: hit.driverId,
      localityName: hit.name,
      count: riders,
      departureId: hit.departureId,
      localityId: hit.localityId,
    });
  }
  return pending;
}

async function loadApprovedShapes(): Promise<Shape[]> {
  const rows = await query(
    (sql) => sql<
      {
        departure_id: string;
        driver_id: string;
        stop_id: string;
        stop_name: string;
        city_id: string;
      }[]
    >`
      SELECT
        d.id AS departure_id,
        r.driver_id,
        s.id AS stop_id,
        s.name AS stop_name,
        s.city_id
      FROM driver_departures d
      JOIN driver_routes r ON r.id = d.route_id
      JOIN driver_departure_stops ds ON ds.departure_id = d.id
      JOIN stops s ON s.id = ds.stop_id
      WHERE r.status = 'approved'
      ORDER BY d.id, ds.position
    `,
  );
  const grouped = new Map<string, Shape>();
  for (const row of rows) {
    if (!isDriverId(row.driver_id)) {
      continue;
    }
    let shape = grouped.get(row.departure_id);
    if (!shape) {
      shape = { departureId: row.departure_id, driverId: row.driver_id, stops: [] };
      grouped.set(row.departure_id, shape);
    }
    shape.stops.push({ id: row.stop_id, name: row.stop_name, cityId: row.city_id });
  }
  return [...grouped.values()].filter((shape) => shape.stops.length >= 2);
}

function demandSalt(): Promise<string> {
  const scope = globalThis as SaltScope;
  if (!scope.__drumBunDemandSalt) {
    scope.__drumBunDemandSalt = loadSalt().catch((error: unknown) => {
      scope.__drumBunDemandSalt = undefined;
      throw error;
    });
  }
  return scope.__drumBunDemandSalt;
}

async function loadSalt(): Promise<string> {
  const fresh = randomBytes(32).toString("base64url");
  await query(
    (sql) => sql`
      INSERT INTO app_secrets (name, value, created_at)
      VALUES (${SALT_NAME}, ${fresh}, now())
      ON CONFLICT (name) DO NOTHING
    `,
  );
  const rows = await query(
    (sql) => sql<{ value: string }[]>`SELECT value FROM app_secrets WHERE name = ${SALT_NAME}`,
  );
  const value = rows[0]?.value;
  if (!value || value.length < 32) {
    throw new Error("Demand salt is missing.");
  }
  return value;
}

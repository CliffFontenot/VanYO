import { clientIp, readSignedDriverId } from "@/lib/drive-access";
import { ROADS_NOTICE, STATIONS_NOTICE, loadCityStations, loadRoadOptions } from "@/lib/osm";

const OSM_WINDOW_MS = 10 * 60 * 1000;
const OSM_MAX_PER_IP = 24;

function osmIpHits(): Map<string, number[]> {
  const scope = globalThis as typeof globalThis & { __drumBunOsmIp?: Map<string, number[]> };
  scope.__drumBunOsmIp ??= new Map();
  return scope.__drumBunOsmIp;
}

function allowOsmIp(ip: string): boolean {
  const now = Date.now();
  const hits = osmIpHits();
  const recent = (hits.get(ip) ?? []).filter((at) => now - at < OSM_WINDOW_MS);
  if (recent.length >= OSM_MAX_PER_IP) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 500) {
    const oldest = hits.keys().next().value;
    if (oldest) {
      hits.delete(oldest);
    }
  }
  return true;
}

/**
 * Station and road lookups for the driver form. A route handler, not a server action:
 * Next runs server actions one at a time per page, so a slow OpenStreetMap call would hold up Salvează.
 */
export async function POST(request: Request): Promise<Response> {
  // A cross-site form cannot send application/json without a preflight, so this also blocks CSRF.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 415 });
  }
  if (!allowOsmIp(await clientIp())) {
    return Response.json(
      { ok: false, error: "Prea multe căutări de stații. Încearcă peste câteva minute." },
      { status: 429 },
    );
  }
  const driverId = await readSignedDriverId();
  if (!driverId) {
    return Response.json({ ok: false, error: "Verifică numărul de telefon ca să continui." }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (input.kind === "stations" && typeof input.cityId === "string") {
    try {
      const loaded = await loadCityStations(input.cityId, driverId);
      return Response.json({ ok: true, stations: loaded.stations, notice: loaded.notice });
    } catch {
      console.error("[onboarding] stations failed");
      return Response.json({ ok: true, stations: [], notice: STATIONS_NOTICE });
    }
  }
  if (input.kind === "roads") {
    const numbers = [input.startLatitude, input.startLongitude, input.endLatitude, input.endLongitude];
    if (!numbers.every((value) => typeof value === "number" && Number.isFinite(value))) {
      return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
    }
    const [startLatitude, startLongitude, endLatitude, endLongitude] = numbers as number[];
    try {
      const loaded = await loadRoadOptions({
        startLatitude: startLatitude as number,
        startLongitude: startLongitude as number,
        endLatitude: endLatitude as number,
        endLongitude: endLongitude as number,
      });
      if ("error" in loaded) {
        return Response.json({ ok: false, error: loaded.error });
      }
      return Response.json({ ok: true, roads: loaded.roads, notice: loaded.notice });
    } catch {
      console.error("[onboarding] roads failed");
      return Response.json({ ok: true, roads: [], notice: ROADS_NOTICE });
    }
  }
  return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
}

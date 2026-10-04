import type { RoadChoice, StationChoice } from "@/lib/osm";

type Fail = { ok: false; error: string };

async function post<T>(payload: Record<string, unknown>, fallback: T): Promise<T | Fail> {
  try {
    const response = await fetch("/api/onboarding/osm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    });
    const data = (await response.json()) as T | Fail;
    return data;
  } catch {
    return fallback;
  }
}

/** Browser side of /api/onboarding/osm. The server alone talks to OpenStreetMap. */
export function loadDepartureStations(
  cityId: string,
): Promise<{ ok: true; stations: StationChoice[]; notice: string | null } | Fail> {
  return post(
    { kind: "stations", cityId },
    { ok: true as const, stations: [], notice: "Nu am putut încărca stațiile. Poți adăuga oprirea după nume și pin." },
  );
}

export function loadDepartureRoads(input: {
  startLatitude: number;
  startLongitude: number;
  endLatitude: number;
  endLongitude: number;
}): Promise<{ ok: true; roads: RoadChoice[]; notice: string | null } | Fail> {
  return post(
    { kind: "roads", ...input },
    { ok: true as const, roads: [], notice: "Nu am putut încărca drumurile. Poți adăuga opririle după nume și pin." },
  );
}

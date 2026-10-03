import { connection } from "next/server";
import { query } from "@/lib/db";
import { parseLiveLocationUrl } from "@/lib/map-link";

type LocationRow = {
  trip_id: string;
  url: string;
};

export async function readLocationMap(): Promise<Map<string, string>> {
  await connection();
  const rows = await query(
    (sql) => sql<LocationRow[]>`SELECT trip_id, url FROM locations`,
  );
  const locations = new Map<string, string>();
  for (const row of rows) {
    const location = parseLocation({ tripId: row.trip_id, url: row.url });
    if (location) {
      locations.set(location.tripId, location.url);
    }
  }
  return locations;
}

export function locationsFromJson(raw: string): { tripId: string; url: string }[] {
  return [...parseLocations(raw).entries()].map(([tripId, url]) => ({ tripId, url }));
}

export async function saveSampleTripLocation(tripId: string, url: string | null): Promise<void> {
  if (url) {
    await query(
      (sql) => sql`
        INSERT INTO locations (trip_id, url)
        VALUES (${tripId}, ${url})
        ON CONFLICT (trip_id) DO UPDATE SET url = EXCLUDED.url
      `,
    );
    return;
  }
  await query((sql) => sql`DELETE FROM locations WHERE trip_id = ${tripId}`);
}

function parseLocations(raw: string): Map<string, string> {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.locations)) {
    throw new Error("Locations file must contain a locations array.");
  }
  const locations = new Map<string, string>();
  for (const item of parsed.locations) {
    const location = parseLocation(item);
    if (location) {
      locations.set(location.tripId, location.url);
    }
  }
  return locations;
}

function parseLocation(value: unknown): { tripId: string; url: string } | null {
  if (!isRecord(value)) {
    return null;
  }
  const { tripId, url } = value;
  if (typeof tripId !== "string" || !/^sample-[a-z0-9-]+$/.test(tripId)) {
    return null;
  }
  if (typeof url !== "string") {
    return null;
  }
  const parsed = parseLiveLocationUrl(url);
  if (!parsed || parsed === "invalid") {
    return null;
  }
  return { tripId, url: parsed };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

import { connection } from "next/server";
import { query, transaction } from "@/lib/db";
import {
  cleanOcasieName,
  cleanOcasieNote,
  corridorFallbackPin,
  isNearCorridor,
  isOcasieId,
  isOcasiePinSource,
  isOcasieStatus,
  isStoredCoordinate,
  parseHeadcount,
  roundStoredPin,
  type Ocasie,
  type OcasiePinSource,
} from "@/lib/ocazie";

const TRIP_ID_PATTERN = /^(sample|operator)-[a-z0-9-]+$/;

export type NewOcasie = {
  name: string;
  headcount: number;
  note: string;
  latitude: number;
  longitude: number;
  pinSource: OcasiePinSource;
};

type OcasieRow = {
  id: string;
  name: string;
  headcount: number;
  note: string;
  latitude: number;
  longitude: number;
  pin_source: string;
  status: string;
  accepted_trip_id: string | null;
  ignored_trip_ids: unknown;
  created_at: string;
};

export async function readOcasii(): Promise<Ocasie[]> {
  await connection();
  const rows = await query(
    (sql) => sql<OcasieRow[]>`
      SELECT
        id, name, headcount, note, latitude, longitude, pin_source, status,
        accepted_trip_id, ignored_trip_ids, created_at
      FROM ocasii
      ORDER BY created_at, id
    `,
  );
  return rows.flatMap((row) => {
    const request = parseOcasie(rowToValue(row));
    return request ? [request] : [];
  });
}

export async function readOcasie(id: string): Promise<Ocasie | null> {
  await connection();
  if (!isOcasieId(id)) {
    return null;
  }
  const rows = await query(
    (sql) => sql<OcasieRow[]>`
      SELECT
        id, name, headcount, note, latitude, longitude, pin_source, status,
        accepted_trip_id, ignored_trip_ids, created_at
      FROM ocasii
      WHERE id = ${id}
    `,
  );
  const row = rows[0];
  return row ? parseOcasie(rowToValue(row)) : null;
}

export function ocasiiFromJson(raw: string): Ocasie[] {
  return parseOcasii(raw);
}

export async function saveOcasie(input: NewOcasie): Promise<Ocasie> {
  const name = cleanOcasieName(input.name);
  const note = cleanOcasieNote(input.note);
  const headcount = parseHeadcount(String(input.headcount));
  if (!name || !note || headcount === null || !isOcasiePinSource(input.pinSource)) {
    throw new Error("Ocasie is invalid.");
  }
  const pin =
    input.pinSource === "corridor"
      ? corridorFallbackPin()
      : roundStoredPin(input.latitude, input.longitude);
  if (!pin || !isStoredCoordinate(pin.latitude, pin.longitude)) {
    throw new Error("Ocasie pin is invalid.");
  }

  const saved: Ocasie = {
    id: `ocazie-${crypto.randomUUID()}`,
    name,
    headcount,
    note,
    latitude: pin.latitude,
    longitude: pin.longitude,
    pinSource: input.pinSource,
    status: "open",
    acceptedTripId: null,
    ignoredTripIds: [],
    createdAt: new Date().toISOString(),
  };

  await query(
    (sql) => sql`
      INSERT INTO ocasii (
        id, name, headcount, note, latitude, longitude, pin_source, status,
        accepted_trip_id, ignored_trip_ids, created_at
      ) VALUES (
        ${saved.id}, ${saved.name}, ${saved.headcount}, ${saved.note},
        ${saved.latitude}, ${saved.longitude}, ${saved.pinSource}, ${saved.status},
        ${saved.acceptedTripId}, ${sql.json(saved.ignoredTripIds)}, ${saved.createdAt}
      )
    `,
  );

  return saved;
}

export async function acceptOcasie(
  id: string,
  tripId: string,
): Promise<"ok" | "missing" | "closed" | "far"> {
  if (!isOcasieId(id) || !TRIP_ID_PATTERN.test(tripId)) {
    return "missing";
  }

  return transaction(async (tx) => {
    const rows = await tx<OcasieRow[]>`
      SELECT
        id, name, headcount, note, latitude, longitude, pin_source, status,
        accepted_trip_id, ignored_trip_ids, created_at
      FROM ocasii
      WHERE id = ${id}
      FOR UPDATE
    `;
    const current = rows[0] ? parseOcasie(rowToValue(rows[0])) : null;
    if (!current) {
      return "missing";
    }
    if (current.status !== "open") {
      return "closed";
    }
    if (!isNearCorridor(current.latitude, current.longitude)) {
      return "far";
    }
    await tx`
      UPDATE ocasii
      SET status = ${"accepted"}, accepted_trip_id = ${tripId}
      WHERE id = ${id}
    `;
    return "ok";
  });
}

export async function ignoreOcasie(
  id: string,
  tripId: string,
): Promise<"ok" | "missing" | "closed"> {
  if (!isOcasieId(id) || !TRIP_ID_PATTERN.test(tripId)) {
    return "missing";
  }

  return transaction(async (tx) => {
    const rows = await tx<OcasieRow[]>`
      SELECT
        id, name, headcount, note, latitude, longitude, pin_source, status,
        accepted_trip_id, ignored_trip_ids, created_at
      FROM ocasii
      WHERE id = ${id}
      FOR UPDATE
    `;
    const current = rows[0] ? parseOcasie(rowToValue(rows[0])) : null;
    if (!current) {
      return "missing";
    }
    if (current.status !== "open") {
      return "closed";
    }
    if (!current.ignoredTripIds.includes(tripId)) {
      await tx`
        UPDATE ocasii
        SET ignored_trip_ids = ${tx.json([...current.ignoredTripIds, tripId])}
        WHERE id = ${id}
      `;
    }
    return "ok";
  });
}

function rowToValue(row: OcasieRow): unknown {
  return {
    id: row.id,
    name: row.name,
    headcount: row.headcount,
    note: row.note,
    latitude: row.latitude,
    longitude: row.longitude,
    pinSource: row.pin_source,
    status: row.status,
    acceptedTripId: row.accepted_trip_id,
    ignoredTripIds: row.ignored_trip_ids,
    createdAt: row.created_at,
  };
}

function parseOcasii(raw: string): Ocasie[] {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.requests)) {
    throw new Error("Ocasii file must contain a requests array.");
  }
  return parsed.requests.flatMap((item) => {
    const request = parseOcasie(item);
    return request ? [request] : [];
  });
}

function parseOcasie(value: unknown): Ocasie | null {
  if (!isRecord(value)) {
    return null;
  }
  const {
    id,
    name,
    headcount,
    note,
    latitude,
    longitude,
    pinSource,
    status,
    acceptedTripId,
    ignoredTripIds,
    createdAt,
  } = value;
  if (typeof id !== "string" || !isOcasieId(id)) {
    return null;
  }
  if (typeof name !== "string" || cleanOcasieName(name) !== name) {
    return null;
  }
  if (typeof headcount !== "number" || parseHeadcount(String(headcount)) !== headcount) {
    return null;
  }
  if (typeof note !== "string" || cleanOcasieNote(note) !== note) {
    return null;
  }
  if (!isStoredCoordinate(latitude, longitude)) {
    return null;
  }
  if (typeof pinSource !== "string" || !isOcasiePinSource(pinSource)) {
    return null;
  }
  if (typeof status !== "string" || !isOcasieStatus(status)) {
    return null;
  }
  if (typeof createdAt !== "string" || createdAt.length === 0) {
    return null;
  }
  const ignored = parseTripIds(ignoredTripIds);
  if (!ignored) {
    return null;
  }
  if (status === "open") {
    if (acceptedTripId !== null) {
      return null;
    }
    return {
      id,
      name,
      headcount,
      note,
      latitude: latitude as number,
      longitude: longitude as number,
      pinSource,
      status,
      acceptedTripId: null,
      ignoredTripIds: ignored,
      createdAt,
    };
  }
  if (typeof acceptedTripId !== "string" || !TRIP_ID_PATTERN.test(acceptedTripId)) {
    return null;
  }
  return {
    id,
    name,
    headcount,
    note,
    latitude: latitude as number,
    longitude: longitude as number,
    pinSource,
    status,
    acceptedTripId,
    ignoredTripIds: ignored,
    createdAt,
  };
}

function parseTripIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !TRIP_ID_PATTERN.test(item) || ids.includes(item)) {
      return null;
    }
    ids.push(item);
  }
  return ids;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

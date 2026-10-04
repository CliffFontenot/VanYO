import { createHash, randomBytes } from "node:crypto";
import { knownStop } from "@/lib/catalog-shared";
import { query, transaction, type Tx } from "@/lib/db";
import { formatDateTimeRo } from "@/lib/format";
import { isLocalityId, localityById } from "@/lib/localities";
import { placeById } from "@/lib/places";
import type { ManualWaitlistGroup, WaitlistRouteGroup } from "@/lib/waitlist-public";

export type { ManualWaitlistGroup, WaitlistEntryView, WaitlistNoticeCode, WaitlistRouteGroup } from "@/lib/waitlist-public";
export { WAITLIST_NOTICES } from "@/lib/waitlist-public";

const SALT_NAME = "waitlist-ip-salt";
const IP_LIMIT = 3;

type SaltScope = typeof globalThis & { __drumBunWaitlistSalt?: Promise<string> };

type SaveInput = {
  fromId: string;
  toId: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  ip: string;
  fromLocalityId?: string | null;
  toLocalityId?: string | null;
};

type WaitlistRow = {
  id: string;
  from_place: string;
  to_place: string;
  from_locality_id: string | null;
  to_locality_id: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  created_at: Date | string;
};

/**
 * Salt for the IP hash. 32 random bytes, created once in app_secrets, shared by the Mac and Vercel.
 * The raw address is never stored.
 */
function waitlistIpSalt(): Promise<string> {
  const scope = globalThis as SaltScope;
  if (!scope.__drumBunWaitlistSalt) {
    scope.__drumBunWaitlistSalt = loadSalt().catch((error: unknown) => {
      scope.__drumBunWaitlistSalt = undefined;
      throw error;
    });
  }
  return scope.__drumBunWaitlistSalt;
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
    throw new Error("Waitlist salt is missing.");
  }
  return value;
}

function hashIp(salt: string, ip: string): string {
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

/**
 * Insert a waitlist row. A contact already saved for this route today gets "ok" again and no second row.
 * More than 3 new rows for one IP hash in an hour returns "rate".
 */
export async function signUpForRoute(input: SaveInput): Promise<"ok" | "rate"> {
  const ipHash = hashIp(await waitlistIpSalt(), input.ip);
  return transaction(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-waitlist-ip:${ipHash}`}))`;
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-waitlist-route:${input.fromId}:${input.toId}`}))`;
    await tx`
      DELETE FROM route_waitlist
      WHERE created_at < now() - interval '12 months'
    `;
    if (await duplicateToday(tx, input)) {
      return "ok";
    }
    const [count] = await tx<{ n: number }[]>`
      SELECT count(*)::int AS n
      FROM route_waitlist
      WHERE ip_hash = ${ipHash}
        AND created_at > now() - interval '1 hour'
    `;
    if ((count?.n ?? 0) >= IP_LIMIT) {
      return "rate";
    }
    await tx`
      INSERT INTO route_waitlist (
        id, from_place, to_place, from_locality_id, to_locality_id,
        phone, email, note, consent_at, ip_hash, created_at
      ) VALUES (
        ${crypto.randomUUID()},
        ${input.fromId},
        ${input.toId},
        ${input.fromLocalityId ?? null},
        ${input.toLocalityId ?? null},
        ${input.phone},
        ${input.email},
        ${input.note},
        now(),
        ${ipHash},
        now()
      )
    `;
    return "ok";
  });
}

async function duplicateToday(tx: Tx, input: SaveInput): Promise<boolean> {
  if (input.phone) {
    const rows = await tx<{ id: string }[]>`
      SELECT id
      FROM route_waitlist
      WHERE from_place = ${input.fromId}
        AND to_place = ${input.toId}
        AND phone = ${input.phone}
        AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Bucharest') AT TIME ZONE 'Europe/Bucharest'
      LIMIT 1
    `;
    if (rows.length > 0) {
      return true;
    }
  }
  if (input.email) {
    const rows = await tx<{ id: string }[]>`
      SELECT id
      FROM route_waitlist
      WHERE from_place = ${input.fromId}
        AND to_place = ${input.toId}
        AND email = ${input.email}
        AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Bucharest') AT TIME ZONE 'Europe/Bucharest'
      LIMIT 1
    `;
    if (rows.length > 0) {
      return true;
    }
  }
  return false;
}

export async function listWaitlistGroups(): Promise<WaitlistRouteGroup[]> {
  await query(
    (sql) => sql`
      DELETE FROM route_waitlist
      WHERE created_at < now() - interval '12 months'
    `,
  );
  const rows = await loadWaitlistRows();
  const groups: WaitlistRouteGroup[] = [];
  const byRoute = new Map<string, WaitlistRouteGroup>();
  for (const row of rows) {
    if (row.from_locality_id || row.to_locality_id) {
      continue;
    }
    const key = `${row.from_place}\t${row.to_place}`;
    let group = byRoute.get(key);
    if (!group) {
      const from = placeById(row.from_place)?.name ?? row.from_place;
      const to = placeById(row.to_place)?.name ?? row.to_place;
      group = {
        key,
        routeLabel: `${from} – ${to}`,
        countLabel: "",
        entries: [],
      };
      byRoute.set(key, group);
      groups.push(group);
    }
    group.entries.push({
      id: row.id,
      phone: row.phone,
      email: row.email,
      note: row.note,
      createdLabel: formatDateTimeRo(instant(row.created_at)),
    });
  }
  for (const group of groups) {
    group.countLabel = group.entries.length === 1 ? "1 înscriere" : `${group.entries.length} înscrieri`;
  }
  return groups;
}

/** Phone or email rows for a locality. Push cannot reach these, so admin contacts them by hand. */
export async function listManualWaitlist(): Promise<ManualWaitlistGroup[]> {
  const rows = await loadWaitlistRows();
  const groups: ManualWaitlistGroup[] = [];
  const byLocality = new Map<string, ManualWaitlistGroup>();
  for (const row of rows) {
    const ids = [row.from_locality_id, row.to_locality_id].filter((id): id is string => Boolean(id));
    const seen = new Set<string>();
    for (const localityId of ids) {
      if (seen.has(localityId)) {
        continue;
      }
      seen.add(localityId);
      let group = byLocality.get(localityId);
      if (!group) {
        group = {
          localityId,
          localityLabel: isLocalityId(localityId) ? (localityById(localityId)?.label ?? localityId) : localityId,
          entries: [],
        };
        byLocality.set(localityId, group);
        groups.push(group);
      }
      group.entries.push({
        id: row.id,
        phone: row.phone,
        email: row.email,
        note: row.note,
        createdLabel: formatDateTimeRo(instant(row.created_at)),
        routeLabel: `${endLabel(row.from_place)} – ${endLabel(row.to_place)}`,
      });
    }
  }
  return groups;
}

async function loadWaitlistRows(): Promise<WaitlistRow[]> {
  return query(
    (sql) => sql<WaitlistRow[]>`
      SELECT id, from_place, to_place, from_locality_id, to_locality_id, phone, email, note, created_at
      FROM route_waitlist
      ORDER BY created_at DESC
    `,
  );
}

function endLabel(token: string): string {
  const place = placeById(token);
  if (place) {
    return place.name;
  }
  if (isLocalityId(token)) {
    return localityById(token)?.label ?? token;
  }
  return knownStop(token)?.name ?? token;
}

export async function deleteWaitlist(id: string): Promise<boolean> {
  const rows = await query(
    (sql) => sql<{ id: string }[]>`
      DELETE FROM route_waitlist
      WHERE id = ${id}
      RETURNING id
    `,
  );
  return rows.length > 0;
}

function instant(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return value;
}

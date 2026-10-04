import { after } from "next/server";
import webpush from "web-push";
import { BRAND_NAME } from "@/lib/brand";
import { query } from "@/lib/db";
import { isLocalityId, localitiesWithin, localityById } from "@/lib/localities";
import { SERVED_METERS } from "@/lib/locality-match";

const SEND_TIMEOUT_MS = 4_000;

type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

type StoredSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type PushScope = typeof globalThis & { __drumBunVapidReady?: boolean };

/** Public key for the browser. Null when any VAPID value is missing or the subject is not mailto/https. */
export function pushPublicConfig(): { publicKey: string } | null {
  const config = readVapid();
  return config ? { publicKey: config.publicKey } : null;
}

export function scheduleRiderServed(points: readonly { latitude: number; longitude: number }[]): void {
  const pins = points.filter(
    (point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude),
  );
  if (pins.length === 0 || !readVapid()) {
    return;
  }
  after(() => {
    return notifyRidersNear(pins).catch(() => {
      console.error("[push] rider notify failed");
    });
  });
}

export async function notifyDriverDemand(input: {
  driverId: string;
  localityName: string;
  count: number;
  departureId: string;
  localityId: string;
}): Promise<void> {
  if (!ensureVapid()) {
    return;
  }
  const rows = await query(
    (sql) => sql<StoredSubscription[]>`
      SELECT id, endpoint, p256dh, auth
      FROM push_subscriptions
      WHERE role = 'driver' AND driver_id = ${input.driverId}
    `,
  );
  const payload = JSON.stringify({
    title: "Cerere nouă pe ruta ta",
    body: demandBody(input.count, input.localityName),
    url: `/sofer/rute?departure=${encodeURIComponent(input.departureId)}&locality=${encodeURIComponent(input.localityId)}`,
  });
  for (const row of rows) {
    await deliver(row, payload);
  }
}

async function notifyRidersNear(points: readonly { latitude: number; longitude: number }[]): Promise<void> {
  if (!ensureVapid()) {
    return;
  }
  const localities = new Map<string, { id: string; name: string }>();
  for (const point of points) {
    for (const locality of localitiesWithin(point.latitude, point.longitude, SERVED_METERS)) {
      localities.set(locality.id, { id: locality.id, name: locality.name });
    }
  }
  for (const locality of localities.values()) {
    const rows = await query(
      (sql) => sql<StoredSubscription[]>`
        SELECT id, endpoint, p256dh, auth
        FROM push_subscriptions
        WHERE role = 'rider' AND locality_id = ${locality.id}
      `,
    );
    const payload = JSON.stringify({
      title: BRAND_NAME,
      body: `${BRAND_NAME} oprește acum în ${locality.name}`,
      url: `/?from=${encodeURIComponent(locality.id)}`,
    });
    for (const row of rows) {
      const key = `rider:${row.id}:${locality.id}`;
      if (!(await claimSend(key))) {
        continue;
      }
      await deliver(row, payload);
    }
  }
}

export function readPushEndpoint(value: unknown): string | null {
  if (typeof value !== "string" || !httpsEndpoint(value)) {
    return null;
  }
  return value;
}

export function readPushSubscription(value: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const keys = record.keys;
  if (typeof record.endpoint !== "string" || !keys || typeof keys !== "object") {
    return null;
  }
  const keyRecord = keys as Record<string, unknown>;
  const endpoint = record.endpoint;
  const p256dh = keyRecord.p256dh;
  const auth = keyRecord.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string") {
    return null;
  }
  if (!httpsEndpoint(endpoint) || p256dh.length < 8 || p256dh.length > 200 || auth.length < 8 || auth.length > 200) {
    return null;
  }
  if (/\s/.test(p256dh) || /\s/.test(auth)) {
    return null;
  }
  return { endpoint, p256dh, auth };
}

export function riderLocalityId(value: unknown): string | null {
  if (typeof value !== "string" || !isLocalityId(value)) {
    return null;
  }
  return localityById(value) ? value : null;
}

async function deliver(row: StoredSubscription, payload: string): Promise<void> {
  try {
    await webpush.sendNotification(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      payload,
      { timeout: SEND_TIMEOUT_MS },
    );
    await query(
      (sql) => sql`
        UPDATE push_subscriptions
        SET last_sent_at = now()
        WHERE id = ${row.id}
      `,
    );
  } catch (error) {
    const status = pushStatus(error);
    if (status === 404 || status === 410) {
      await query((sql) => sql`DELETE FROM push_subscriptions WHERE id = ${row.id}`);
      return;
    }
    console.error(`[push] send failed${status === null ? "" : ` ${status}`}`);
  }
}

async function claimSend(key: string): Promise<boolean> {
  if (key.length < 8 || key.length > 160) {
    return false;
  }
  const rows = await query(
    (sql) => sql<{ claim_key: string }[]>`
      INSERT INTO push_claims (claim_key, created_at)
      VALUES (${key}, now())
      ON CONFLICT (claim_key) DO NOTHING
      RETURNING claim_key
    `,
  );
  return rows.length > 0;
}

function demandBody(count: number, name: string): string {
  if (count === 1) {
    return `1 persoană vrea îmbarcare în ${name}`;
  }
  return `${count} persoane vor îmbarcare în ${name}`;
}

function readVapid(): VapidConfig | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = process.env.VAPID_SUBJECT?.trim() ?? "";
  if (!publicKey || !privateKey || publicKey.length > 200 || privateKey.length > 200) {
    return null;
  }
  if (!subject.startsWith("mailto:") && !subject.startsWith("https://")) {
    return null;
  }
  if (subject.length > 200) {
    return null;
  }
  return { publicKey, privateKey, subject };
}

function ensureVapid(): boolean {
  const config = readVapid();
  if (!config) {
    return false;
  }
  const scope = globalThis as PushScope;
  if (scope.__drumBunVapidReady) {
    return true;
  }
  try {
    webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  } catch {
    console.error("[push] not configured");
    return false;
  }
  scope.__drumBunVapidReady = true;
  return true;
}

function httpsEndpoint(value: string): boolean {
  if (!value.startsWith("https://") || value.length < 12 || value.length > 2000 || /\s/.test(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && isPushServiceHost(url.hostname);
  } catch {
    return false;
  }
}

/**
 * The server POSTs to stored endpoints, so only the browsers' push services are accepted
 * (Chrome/Android FCM, Firefox, Safari/iOS, Edge). Anything else could make the server call arbitrary hosts.
 */
const PUSH_SERVICE_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];

function isPushServiceHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function pushStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("statusCode" in error)) {
    return null;
  }
  const status = (error as { statusCode: unknown }).statusCode;
  return typeof status === "number" ? status : null;
}

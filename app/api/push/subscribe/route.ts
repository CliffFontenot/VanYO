import { clientIp, readSignedDriverId } from "@/lib/drive-access";
import { allowIp } from "@/lib/ip-limit";
import { query } from "@/lib/db";
import { readPushSubscription, riderLocalityId } from "@/lib/push";

const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_IP = 15;

export async function POST(request: Request): Promise<Response> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 415 });
  }
  if (!allowIp("push-subscribe", await clientIp(), MAX_PER_IP, WINDOW_MS)) {
    return Response.json({ ok: false, error: "Prea multe încercări. Încearcă mai târziu." }, { status: 429 });
  }
  const text = await request.text();
  if (text.length > 8_000) {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  const subscription = readPushSubscription(input.subscription);
  if (!subscription || (input.role !== "driver" && input.role !== "rider")) {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
  }
  if (input.role === "driver") {
    const driverId = await readSignedDriverId();
    if (!driverId) {
      return Response.json({ ok: false, error: "Verifică numărul de telefon ca să continui." }, { status: 401 });
    }
    await saveSubscription({ role: "driver", driverId, localityId: null, subscription });
    return Response.json({ ok: true });
  }
  const localityId = riderLocalityId(input.localityId);
  if (!localityId) {
    return Response.json({ ok: false, error: "Cerere invalidă." }, { status: 400 });
  }
  await saveSubscription({ role: "rider", driverId: null, localityId, subscription });
  return Response.json({ ok: true });
}

async function saveSubscription(input: {
  role: "driver" | "rider";
  driverId: string | null;
  localityId: string | null;
  subscription: { endpoint: string; p256dh: string; auth: string };
}): Promise<void> {
  const id = `push-${crypto.randomUUID()}`;
  await query(
    (sql) => sql`
      INSERT INTO push_subscriptions (
        id, role, driver_id, locality_id, endpoint, p256dh, auth, created_at
      ) VALUES (
        ${id},
        ${input.role},
        ${input.driverId},
        ${input.localityId},
        ${input.subscription.endpoint},
        ${input.subscription.p256dh},
        ${input.subscription.auth},
        now()
      )
      ON CONFLICT (endpoint) DO UPDATE SET
        role = EXCLUDED.role,
        driver_id = EXCLUDED.driver_id,
        locality_id = EXCLUDED.locality_id,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth
    `,
  );
}

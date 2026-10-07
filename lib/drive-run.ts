import { revalidatePath } from "next/cache";
import { getDeparture } from "@/lib/departures";
import { noteDriverRun } from "@/lib/driver-activity";
import { driveDeniedMessage } from "@/lib/drive-access";
import { saveRunningPhoneFix } from "@/lib/phone-fix";
import { parseOptionalGpsPost, type GpsPostPoint } from "@/lib/phone-position";
import type { RunCode } from "@/lib/run";
import { saveRunState } from "@/lib/run-state";
import { readStripeSecretKey, TestKeyRequiredError } from "@/lib/stripe-key";

const INVALID_POSITION_ERROR = "Locația telefonului nu este validă.";
const MAX_BODY_CHARS = 4_000;

export type DriveRunResult =
  | { ok: true; changed: boolean; tripId: string }
  | { ok: false; status: 401 | 404 | 500; error: string };

export async function commitDriveRun(tripId: string, code: RunCode): Promise<DriveRunResult> {
  const ready = await drivePostReady(tripId);
  if (!ready.ok) {
    return ready;
  }

  const trip = await getDeparture(tripId);
  if (!trip) {
    return { ok: false, status: 404, error: "Cursa nu există." };
  }

  const saved = await saveRunState({
    tripId: trip.id,
    date: trip.date,
    code,
  });
  if (saved.changed) {
    try {
      await noteDriverRun(trip.id, code, saved.state.updatedAt);
    } catch {
      console.error("[activity] drive event was not stored");
    }
    revalidatePath(`/drive/${trip.id}`);
    revalidatePath(`/trips/${trip.id}`);
    revalidatePath("/trips");
    revalidatePath("/admin");
  }
  return { ok: true, changed: saved.changed, tripId: trip.id };
}

export async function postTripOnline(tripId: string, request: Request): Promise<Response> {
  const ready = await drivePostReady(tripId);
  if (!ready.ok) {
    return jsonResult(ready);
  }

  const body = await readJsonBody(request);
  if (!body.ok) {
    return Response.json({ error: INVALID_POSITION_ERROR }, { status: 400 });
  }
  const parsed = parseOptionalGpsPost(body.value);
  if (!parsed.ok) {
    return Response.json({ error: INVALID_POSITION_ERROR }, { status: 400 });
  }

  const committed = await commitDriveRun(tripId, "in-progress");
  if (!committed.ok) {
    return jsonResult(committed);
  }
  if (parsed.point) {
    await storeOnlinePoint(committed.tripId, parsed.point);
  }
  return Response.json({ ok: true, run: "in-progress" satisfies RunCode });
}

export async function postTripOffline(tripId: string): Promise<Response> {
  const committed = await commitDriveRun(tripId, "finished");
  if (!committed.ok) {
    return jsonResult(committed);
  }
  return Response.json({ ok: true, run: "finished" satisfies RunCode });
}

async function drivePostReady(
  tripId: string,
): Promise<{ ok: true } | { ok: false; status: 401 | 500; error: string }> {
  try {
    readStripeSecretKey();
  } catch (error) {
    if (error instanceof TestKeyRequiredError) {
      console.error("[drive-run] STRIPE_SECRET_KEY must start with sk_test_.");
      return { ok: false, status: 500, error: "Stripe test key required." };
    }
    throw error;
  }

  const denied = await driveDeniedMessage(tripId);
  if (denied) {
    return { ok: false, status: 401, error: denied };
  }
  return { ok: true };
}

async function readJsonBody(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) {
    return { ok: false };
  }
  if (text.trim() === "") {
    return { ok: true, value: {} };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

async function storeOnlinePoint(tripId: string, point: GpsPostPoint): Promise<void> {
  const stored = await saveRunningPhoneFix({
    tripId,
    latitude: point.latitude,
    longitude: point.longitude,
    recordedAt: point.recordedAt,
  });
  if (stored.error) {
    console.error("[gps] Online point was not stored.");
  }
}

function jsonResult(result: { ok: false; status: number; error: string }): Response {
  return Response.json({ error: result.error }, { status: result.status });
}

"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { clientIp, readSignedDriverId, requestIsHttps } from "@/lib/drive-access";
import { driverSessionKey } from "@/lib/session-secret";
import {
  DRIVER_COOKIE_NAME,
  driveCookieOptions,
  sealDriverCookie,
} from "@/lib/drive-pin";
import {
  previewNewStop,
  requestOnboardingCode,
  saveDriverProfile,
  saveDriverRoutes,
  searchStops,
  verifyOnboardingCode,
} from "@/lib/drivers";
import { previewPickup } from "@/lib/pickup-points";
import { fareCellsForGroups } from "@/lib/segment-fares";
import {
  cleanDriverName,
  cleanPlate,
  cleanSeats,
  parseDirectionDraft,
  parseOptionalDirection,
} from "@/lib/onboarding";

export type OnboardingOk = { ok: true };
export type OnboardingFail = { ok: false; error: string };

async function requireDriver(): Promise<{ ok: true; id: string } | OnboardingFail> {
  const id = await readSignedDriverId();
  if (!id) {
    return { ok: false, error: "Verifică numărul de telefon ca să continui." };
  }
  return { ok: true, id };
}

export async function requestPhoneCode(phone: string): Promise<OnboardingOk | OnboardingFail> {
  try {
    return await requestOnboardingCode(phone, await clientIp());
  } catch {
    console.error("[onboarding] code request failed");
    return { ok: false, error: "Nu am putut genera codul. Încearcă din nou." };
  }
}

export async function confirmPhoneCode(
  phone: string,
  code: string,
  ref: string,
): Promise<
  | { ok: true; next: "profile" | "outbound" | "done"; name: string | null; driveHref: string | null }
  | OnboardingFail
> {
  try {
    const result = await verifyOnboardingCode(phone, code, ref);
    if (!result.ok) {
      return result;
    }
    const jar = await cookies();
    jar.set(
      DRIVER_COOKIE_NAME,
      sealDriverCookie(result.driverId, await driverSessionKey()),
      driveCookieOptions(await requestIsHttps()),
    );
    return { ok: true, next: result.next, name: result.name, driveHref: result.driveHref };
  } catch {
    console.error("[onboarding] code verify failed");
    return { ok: false, error: "Nu am putut verifica codul. Încearcă din nou." };
  }
}

export async function saveDriverDetails(input: {
  name: string;
  plate: string;
  seats: string;
}): Promise<OnboardingOk | OnboardingFail> {
  const driver = await requireDriver();
  if (!driver.ok) {
    return driver;
  }
  const name = cleanDriverName(input.name);
  if (!name) {
    return { ok: false, error: "Scrie numele." };
  }
  const plate = cleanPlate(input.plate);
  if (!plate) {
    return { ok: false, error: "Numărul de înmatriculare nu este valid." };
  }
  const seats = cleanSeats(input.seats);
  if (seats === null) {
    return { ok: false, error: "Locurile trebuie să fie între 1 și 80." };
  }
  try {
    return await saveDriverProfile(driver.id, { name, plate, seats });
  } catch {
    console.error("[onboarding] profile save failed");
    return { ok: false, error: "Nu am putut salva datele. Încearcă din nou." };
  }
}

export async function saveDriverRoute(input: {
  outbound: unknown;
  returnRoute: unknown;
}): Promise<{ ok: true; driveHref: string | null } | OnboardingFail> {
  const driver = await requireDriver();
  if (!driver.ok) {
    return driver;
  }
  const outbound = parseDirectionDraft(input.outbound);
  if (!outbound.ok) {
    return outbound;
  }
  const back = parseOptionalDirection(input.returnRoute);
  if (!back.ok) {
    return back;
  }
  try {
    const saved = await saveDriverRoutes(driver.id, outbound.direction, back.direction, await clientIp());
    if (saved.ok) {
      revalidatePath("/admin");
      revalidatePath("/sofer/rute");
    }
    return saved;
  } catch {
    console.error("[onboarding] route save failed");
    return { ok: false, error: "Nu am putut salva ruta. Încearcă din nou." };
  }
}

export async function searchCorridorStops(
  queryText: string,
): Promise<{ id: string; name: string; pending: boolean; latitude: number | null; longitude: number | null }[]> {
  const driver = await requireDriver();
  if (!driver.ok) {
    return [];
  }
  try {
    return await searchStops(queryText, driver.id);
  } catch {
    console.error("[onboarding] stop search failed");
    return [];
  }
}

export async function previewPickupPoint(input: {
  name: string;
  latitude: number;
  longitude: number;
  route: { latitude: number; longitude: number }[];
}): Promise<
  | {
      ok: true;
      stop:
        | { kind: "existing"; id: string; name: string; pending: boolean }
        | { kind: "new"; name: string; latitude: number; longitude: number };
    }
  | OnboardingFail
> {
  const driver = await requireDriver();
  if (!driver.ok) {
    return driver;
  }
  const route = readRoutePoints(input.route);
  try {
    return await previewPickup({
      driverId: driver.id,
      ip: await clientIp(),
      name: input.name,
      latitude: input.latitude,
      longitude: input.longitude,
      route,
    });
  } catch {
    console.error("[onboarding] pickup preview failed");
    return { ok: false, error: "Nu am putut verifica punctul. Încearcă din nou." };
  }
}

function readRoutePoints(value: unknown): { latitude: number; longitude: number }[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const line: { latitude: number; longitude: number }[] = [];
  for (const item of value.slice(0, 16)) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const point = item as { latitude?: unknown; longitude?: unknown };
    if (typeof point.latitude !== "number" || typeof point.longitude !== "number") {
      continue;
    }
    if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) {
      continue;
    }
    line.push({ latitude: point.latitude, longitude: point.longitude });
  }
  return line;
}

export async function previewCorridorStop(input: {
  name: string;
  latitude: number;
  longitude: number;
}): Promise<
  | { ok: true; stop: { kind: "existing"; id: string; name: string } | { kind: "new"; name: string; latitude: number; longitude: number } }
  | OnboardingFail
> {
  try {
    return await previewNewStop(input);
  } catch {
    console.error("[onboarding] stop preview failed");
    return { ok: false, error: "Nu am putut verifica oprirea. Încearcă din nou." };
  }
}

export async function previewSegmentFares(input: {
  priceRon: number;
  stops: { key: string; name: string; latitude: number | null; longitude: number | null }[];
}): Promise<{ fromKey: string; toKey: string; fromName: string; toName: string; suggestedRon: number }[]> {
  const driver = await requireDriver();
  if (!driver.ok || !Number.isInteger(input.priceRon) || input.priceRon < 1 || input.stops.length < 3) {
    return [];
  }
  const stops = input.stops.slice(0, 16).flatMap((stop) => {
    if (typeof stop.key !== "string" || typeof stop.name !== "string" || stop.key.length > 80) {
      return [];
    }
    return [
      {
        id: stop.key,
        name: stop.name.slice(0, 80),
        latitude: typeof stop.latitude === "number" ? stop.latitude : null,
        longitude: typeof stop.longitude === "number" ? stop.longitude : null,
      },
    ];
  });
  if (stops.length < 3) {
    return [];
  }
  try {
    const [cells] = await fareCellsForGroups([
      { key: "preview", departureId: null, fullPriceRon: input.priceRon, stops },
    ]);
    return (cells ?? [])
      .filter((cell) => !cell.locked)
      .map((cell) => ({
        fromKey: cell.fromStopId,
        toKey: cell.toStopId,
        fromName: cell.fromName,
        toName: cell.toName,
        suggestedRon: cell.suggestedRon,
      }));
  } catch {
    console.error("[onboarding] fare preview failed");
    return [];
  }
}

export async function forgetOnboardingPhone(): Promise<OnboardingOk> {
  const jar = await cookies();
  jar.set(DRIVER_COOKIE_NAME, "", {
    ...driveCookieOptions(await requestIsHttps()),
    maxAge: 0,
  });
  return { ok: true };
}

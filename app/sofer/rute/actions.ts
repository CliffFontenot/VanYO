"use server";

import { refresh, revalidatePath } from "next/cache";
import { clientIp, readDriveAccess, readSignedDriverId } from "@/lib/drive-access";
import { isDriverId } from "@/lib/drive-pin";
import { addPickupToDeparture, removePickupFromDeparture } from "@/lib/pickup-points";
import { saveDepartureFareOverrides } from "@/lib/segment-fares";

export type PickupFormState = {
  error: string | null;
};

export async function addDeparturePickup(
  _previous: PickupFormState,
  formData: FormData,
): Promise<PickupFormState> {
  const driverId = await actingDriverId(formData);
  if (!driverId) {
    return { error: "Intră ca șofer ca să continui." };
  }
  const departureId = readText(formData, "departureId").trim();
  const afterPosition = readInteger(formData, "afterPosition");
  const latitude = readNumber(formData, "latitude");
  const longitude = readNumber(formData, "longitude");
  if (afterPosition === null) {
    return { error: "Alege un loc între două opriri." };
  }
  if (latitude === null || longitude === null) {
    return { error: "Alege locul cu harta sau cu locația ta." };
  }
  try {
    const result = await addPickupToDeparture({
      driverId,
      departureId,
      afterPosition,
      name: readText(formData, "name"),
      latitude,
      longitude,
      ip: await clientIp(),
    });
    return finishPickup(result);
  } catch {
    console.error("[pickup] add failed");
    return { error: "Nu am putut salva punctul. Încearcă din nou." };
  }
}

export async function saveDepartureFares(
  _previous: PickupFormState,
  formData: FormData,
): Promise<PickupFormState> {
  const driverId = await actingDriverId(formData);
  if (!driverId) {
    return { error: "Intră ca șofer ca să continui." };
  }
  const cells: { fromStopId: string; toStopId: string; raw: string }[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("fare:") || typeof value !== "string") {
      continue;
    }
    const [, fromStopId, toStopId] = key.split(":");
    if (!fromStopId || !toStopId) {
      continue;
    }
    cells.push({ fromStopId, toStopId, raw: value });
  }
  try {
    const result = await saveDepartureFareOverrides({
      driverId,
      departureId: readText(formData, "departureId").trim(),
      cells,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    revalidatePath("/sofer/rute");
    revalidatePath("/trips");
    revalidatePath("/admin");
    refresh();
    return { error: null };
  } catch {
    console.error("[fares] save failed");
    return { error: "Nu am putut salva prețurile. Încearcă din nou." };
  }
}

export async function removeDeparturePickup(
  _previous: PickupFormState,
  formData: FormData,
): Promise<PickupFormState> {
  const driverId = await actingDriverId(formData);
  if (!driverId) {
    return { error: "Intră ca șofer ca să continui." };
  }
  const position = readInteger(formData, "position");
  if (position === null) {
    return { error: "Poți scoate doar un punct de îmbarcare adăugat de tine." };
  }
  try {
    const result = await removePickupFromDeparture({
      driverId,
      departureId: readText(formData, "departureId").trim(),
      position,
    });
    return finishPickup(result);
  } catch {
    console.error("[pickup] remove failed");
    return { error: "Nu am putut scoate punctul. Încearcă din nou." };
  }
}

/**
 * The signed-in driver may edit only their own routes.
 * An admin with the PIN cookie may edit the driver id from the page, including ?driver=.
 */
async function actingDriverId(formData: FormData): Promise<string | null> {
  const requested = readText(formData, "driverId").trim();
  if (!isDriverId(requested)) {
    return null;
  }
  const [access, signedDriverId] = await Promise.all([readDriveAccess(), readSignedDriverId()]);
  if (signedDriverId === requested) {
    return requested;
  }
  if (access === "open") {
    return requested;
  }
  return null;
}

function finishPickup(
  result: { ok: true; tripIds: string[] } | { ok: false; error: string },
): PickupFormState {
  if (!result.ok) {
    return { error: result.error };
  }
  revalidatePickupPaths(result.tripIds);
  return { error: null };
}

function revalidatePickupPaths(tripIds: readonly string[]): void {
  revalidatePath("/sofer/rute");
  revalidatePath("/");
  revalidatePath("/trips");
  revalidatePath("/admin");
  for (const tripId of tripIds) {
    revalidatePath(`/trips/${tripId}`);
    revalidatePath(`/drive/${tripId}`);
    revalidatePath(`/drive/${tripId}/foaie`);
  }
  refresh();
}

function readText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function readInteger(formData: FormData, key: string): number | null {
  const raw = readText(formData, key).trim();
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  return Number.isInteger(value) ? value : null;
}

function readNumber(formData: FormData, key: string): number | null {
  const raw = readText(formData, key).trim();
  if (!raw) {
    return null;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

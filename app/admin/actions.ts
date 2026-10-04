"use server";

import { refresh, revalidatePath } from "next/cache";
import { getDeparture, saveOperatorTrip, saveOperatorTripLocation } from "@/lib/departures";
import { decideDriverRoute } from "@/lib/drivers";
import { driveDeniedMessage } from "@/lib/drive-access";
import { approvePickup, mergePickup, rejectPickup } from "@/lib/pickup-points";
import { isIsoDate, minutesBetween } from "@/lib/format";
import { saveSampleTripLocation } from "@/lib/locations";
import { parseLiveLocationUrl } from "@/lib/map-link";
import { saveOperatorStatus } from "@/lib/operator-status";
import { isOperatorStatusCode } from "@/lib/trip-status";
import { isRealisticDuration, resolveStopId } from "@/lib/trips";
import { deleteWaitlist } from "@/lib/waitlist";

export type DepartureFormState = {
  error: string | null;
  saved: boolean;
};

export type StatusFormState = {
  error: string | null;
};

export type LocationFormState = {
  error: string | null;
  saved: boolean;
};

export async function addDeparture(
  _previous: DepartureFormState,
  formData: FormData,
): Promise<DepartureFormState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied, saved: false };
  }

  const operatorName = readOperatorName(formData);
  if (!operatorName) {
    return { error: "Scrie numele operatorului.", saved: false };
  }

  const from = resolveStopId(readText(formData, "from").trim());
  const to = resolveStopId(readText(formData, "to").trim());
  if (!from || !to) {
    return {
      error: "Alege un oraș din România.",
      saved: false,
    };
  }
  if (from === to) {
    return { error: "Alege opriri diferite.", saved: false };
  }

  const date = readText(formData, "date").trim();
  if (!isIsoDate(date)) {
    return { error: "Data nu este validă.", saved: false };
  }

  const departsAt = readTime(formData, "departsAt");
  if (!departsAt) {
    return { error: "Ora de plecare nu este validă.", saved: false };
  }
  const arrivesAt = readTime(formData, "arrivesAt");
  if (!arrivesAt) {
    return { error: "Ora de sosire nu este validă.", saved: false };
  }

  let minutes: number;
  try {
    minutes = minutesBetween(departsAt, arrivesAt);
  } catch {
    return { error: "Sosirea trebuie să fie după plecare.", saved: false };
  }
  if (!isRealisticDuration(from, to, minutes)) {
    return { error: "Durata nu se potrivește cu distanța dintre opriri.", saved: false };
  }

  const priceRon = readInteger(formData, "priceRon");
  if (priceRon === null || priceRon < 1 || priceRon > 999) {
    return { error: "Prețul trebuie să fie un număr întreg de RON.", saved: false };
  }

  const seatsLeft = readInteger(formData, "seatsLeft");
  if (seatsLeft === null || seatsLeft > 80) {
    return { error: "Locurile trebuie să fie un număr întreg.", saved: false };
  }

  const locationUrl = parseLiveLocationUrl(readText(formData, "locationUrl"));
  if (locationUrl === "invalid") {
    return { error: "Linkul trebuie să fie o adresă https.", saved: false };
  }

  const trip = await saveOperatorTrip({
    operatorName,
    fromStopId: from,
    toStopId: to,
    date,
    departsAt,
    arrivesAt,
    priceRon,
    seatsLeft,
    locationUrl,
  });
  revalidatePath("/admin");
  revalidatePath("/trips");
  revalidatePath(`/trips/${trip.id}`);
  refresh();
  return { error: null, saved: true };
}

export async function setOperatorTripStatus(
  _previous: StatusFormState,
  formData: FormData,
): Promise<StatusFormState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied };
  }

  const tripId = readText(formData, "tripId").trim();
  const date = readText(formData, "date").trim();
  const status = readText(formData, "status").trim();
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există." };
  }
  if (trip.date !== date) {
    return { error: "Data nu se potrivește cu cursa." };
  }
  if (!isOperatorStatusCode(status)) {
    return { error: "Alege La timp, Întârziat sau Anulată." };
  }

  await saveOperatorStatus({ tripId: trip.id, date: trip.date, code: status });
  revalidatePath("/admin");
  revalidatePath("/trips");
  revalidatePath(`/trips/${trip.id}`);
  refresh();
  return { error: null };
}

export async function setTripLocation(
  _previous: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied, saved: false };
  }

  const tripId = readText(formData, "tripId").trim();
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există.", saved: false };
  }

  const locationUrl = parseLiveLocationUrl(readText(formData, "locationUrl"));
  if (locationUrl === "invalid") {
    return { error: "Linkul trebuie să fie o adresă https.", saved: false };
  }

  if (trip.id.startsWith("operator-")) {
    const updated = await saveOperatorTripLocation(trip.id, locationUrl);
    if (!updated) {
      return { error: "Cursa nu există.", saved: false };
    }
  } else {
    await saveSampleTripLocation(trip.id, locationUrl);
  }

  revalidatePath("/admin");
  revalidatePath("/trips");
  revalidatePath(`/trips/${trip.id}`);
  refresh();
  return { error: null, saved: true };
}

export type RouteDecisionState = {
  error: string | null;
};

export async function approveDriverRoute(
  _previous: RouteDecisionState,
  formData: FormData,
): Promise<RouteDecisionState> {
  return decideRoute(_previous, formData, "approved");
}

export async function rejectDriverRoute(
  _previous: RouteDecisionState,
  formData: FormData,
): Promise<RouteDecisionState> {
  return decideRoute(_previous, formData, "rejected");
}

async function decideRoute(
  _previous: RouteDecisionState,
  formData: FormData,
  status: "approved" | "rejected",
): Promise<RouteDecisionState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied };
  }
  const routeId = readText(formData, "routeId").trim();
  const result = await decideDriverRoute(routeId, status);
  if (result.error) {
    return { error: result.error };
  }
  revalidatePath("/admin");
  revalidatePath("/trips");
  for (const tripId of result.tripIds) {
    revalidatePath(`/trips/${tripId}`);
    revalidatePath(`/drive/${tripId}`);
  }
  refresh();
  return { error: null };
}

const WAITLIST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function deleteWaitlistEntry(
  _previous: RouteDecisionState,
  formData: FormData,
): Promise<RouteDecisionState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied };
  }
  const id = readText(formData, "id").trim();
  if (!WAITLIST_ID.test(id)) {
    return { error: "Înscrierea nu există." };
  }
  const removed = await deleteWaitlist(id);
  if (!removed) {
    return { error: "Înscrierea nu există." };
  }
  revalidatePath("/admin");
  refresh();
  return { error: null };
}

export async function approvePickupPoint(
  _previous: RouteDecisionState,
  formData: FormData,
): Promise<RouteDecisionState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied };
  }
  const stopId = readText(formData, "stopId").trim();
  const corrected = readText(formData, "name");
  try {
    const result = await approvePickup(stopId, corrected.trim().length === 0 ? null : corrected);
    return finishPickupDecision(result);
  } catch {
    console.error("[pickup] approve failed");
    return { error: "Nu am putut aproba punctul. Încearcă din nou." };
  }
}

export async function rejectPickupPoint(
  _previous: RouteDecisionState,
  formData: FormData,
): Promise<RouteDecisionState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied };
  }
  try {
    const result = await rejectPickup(readText(formData, "stopId").trim());
    return finishPickupDecision(result);
  } catch {
    console.error("[pickup] reject failed");
    return { error: "Nu am putut respinge punctul. Încearcă din nou." };
  }
}

export async function mergePickupPoint(
  _previous: RouteDecisionState,
  formData: FormData,
): Promise<RouteDecisionState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied };
  }
  const targetId = readText(formData, "targetId").trim();
  if (!targetId) {
    return { error: "Alege un punct la cel mult 500 m." };
  }
  try {
    const result = await mergePickup(readText(formData, "stopId").trim(), targetId);
    return finishPickupDecision(result);
  } catch {
    console.error("[pickup] merge failed");
    return { error: "Nu am putut uni punctele. Încearcă din nou." };
  }
}

function finishPickupDecision(
  result: { ok: true; tripIds: string[] } | { ok: false; error: string },
): RouteDecisionState {
  if (!result.ok) {
    return { error: result.error };
  }
  revalidatePath("/admin");
  revalidatePath("/sofer/rute");
  revalidatePath("/");
  revalidatePath("/trips");
  for (const tripId of result.tripIds) {
    revalidatePath(`/trips/${tripId}`);
    revalidatePath(`/drive/${tripId}`);
    revalidatePath(`/drive/${tripId}/foaie`);
  }
  refresh();
  return { error: null };
}

function readOperatorName(formData: FormData): string | null {
  const name = readText(formData, "operator").trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 60) {
    return null;
  }
  return name;
}

function readTime(formData: FormData, key: string): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(readText(formData, key).trim());
  if (!match) {
    return null;
  }
  return `${match[1]}:${match[2]}`;
}

function readInteger(formData: FormData, key: string): number | null {
  const raw = readText(formData, key).trim();
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  return Number(raw);
}

function readText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

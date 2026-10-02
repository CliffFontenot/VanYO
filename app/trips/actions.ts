"use server";

import { refresh, revalidatePath } from "next/cache";
import { saveBoarding } from "@/lib/boardings";
import { getDeparture } from "@/lib/departures";
import type { PhoneFix } from "@/lib/phone-position";
import { positionForTrip, readPositions } from "@/lib/positions";
import { addRiderReport } from "@/lib/reports";
import { boardingStops } from "@/lib/route-stops";
import { isDelayChoice } from "@/lib/trip-status";
import { isStopId } from "@/lib/trips";

export type ReportFormState = {
  error: string | null;
  saved: boolean;
};

export async function reportDelay(
  _previous: ReportFormState,
  formData: FormData,
): Promise<ReportFormState> {
  const tripId = String(formData.get("tripId") ?? "").trim();
  const choice = String(formData.get("delay") ?? "").trim();
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există.", saved: false };
  }
  if (!isDelayChoice(choice)) {
    return {
      error: "Alege 10 minute, 20 minute, 30+ minute sau Anulată.",
      saved: false,
    };
  }

  await addRiderReport({
    tripId: trip.id,
    date: trip.date,
    choice,
  });
  revalidatePath(`/trips/${trip.id}`);
  revalidatePath("/trips");
  revalidatePath("/admin");
  refresh();
  return { error: null, saved: true };
}

export type JoinFormState = {
  error: string | null;
  saved: boolean;
};

export async function joinTrip(
  _previous: JoinFormState,
  formData: FormData,
): Promise<JoinFormState> {
  const tripId = String(formData.get("tripId") ?? "").trim();
  const stopId = String(formData.get("stopId") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există.", saved: false };
  }
  if (!name) {
    return { error: "Scrie numele.", saved: false };
  }
  if (name.length > 60) {
    return { error: "Numele este prea lung.", saved: false };
  }
  const allowed = boardingStops(trip.fromStopId, trip.toStopId).some((stop) => stop.id === stopId);
  if (!isStopId(stopId) || !allowed) {
    return { error: "Alege oprirea de urcare.", saved: false };
  }

  await saveBoarding({
    tripId: trip.id,
    date: trip.date,
    name,
    stopId,
  });
  revalidatePath(`/trips/${trip.id}`);
  revalidatePath("/trips");
  revalidatePath(`/drive/${trip.id}`);
  refresh();
  return { error: null, saved: true };
}

export async function readPhonePosition(tripId: string): Promise<PhoneFix | null> {
  const trip = await getDeparture(tripId);
  if (!trip) {
    return null;
  }
  const positions = await readPositions();
  const position = positionForTrip(trip.id, positions);
  if (!position) {
    return null;
  }
  return {
    latitude: position.latitude,
    longitude: position.longitude,
    recordedAt: position.recordedAt,
  };
}

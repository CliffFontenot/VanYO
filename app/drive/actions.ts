"use server";

import { refresh, revalidatePath } from "next/cache";
import { getDeparture } from "@/lib/departures";
import { driveDeniedMessage } from "@/lib/drive-access";
import { cancelTestPaymentRecord } from "@/lib/payments";
import { POSITION_NOT_RUNNING_ERROR, isLatitude, isLongitude } from "@/lib/phone-position";
import { savePhonePosition as writePhonePosition } from "@/lib/positions";
import { isRunCode } from "@/lib/run";
import { readRunStates, runForTrip, saveRunState } from "@/lib/run-state";

export type RunFormState = {
  error: string | null;
};

export async function setTripRun(
  _previous: RunFormState,
  formData: FormData,
): Promise<RunFormState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied };
  }

  const tripId = String(formData.get("tripId") ?? "").trim();
  const code = String(formData.get("run") ?? "").trim();
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există." };
  }
  if (!isRunCode(code)) {
    return { error: "Alege În curs sau Finalizată." };
  }

  await saveRunState({
    tripId: trip.id,
    date: trip.date,
    code,
  });
  revalidatePath(`/drive/${trip.id}`);
  revalidatePath(`/trips/${trip.id}`);
  revalidatePath("/trips");
  revalidatePath("/admin");
  refresh();
  return { error: null };
}

export async function savePhonePosition(
  tripId: string,
  latitude: number,
  longitude: number,
): Promise<{ error: string | null; recordedAt: string | null }> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied, recordedAt: null };
  }

  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există.", recordedAt: null };
  }
  if (!isLatitude(latitude) || !isLongitude(longitude)) {
    return { error: "Locația telefonului nu este validă.", recordedAt: null };
  }
  const runs = await readRunStates();
  if (runForTrip(trip.id, trip.date, runs) !== "in-progress") {
    return { error: POSITION_NOT_RUNNING_ERROR, recordedAt: null };
  }

  // A fix arrives every 15 seconds. Revalidating here would re-render the open drive page each time.
  const saved = await writePhonePosition({
    tripId: trip.id,
    latitude,
    longitude,
  });
  console.info(`[gps] ${saved.recordedAt} ${trip.id} ${saved.latitude},${saved.longitude}`);
  return { error: null, recordedAt: saved.recordedAt };
}

export type CancelPaymentState = {
  error: string | null;
};

export async function cancelTestPayment(
  _previous: CancelPaymentState,
  formData: FormData,
): Promise<CancelPaymentState> {
  const denied = await driveDeniedMessage();
  if (denied) {
    return { error: denied };
  }

  const tripId = String(formData.get("tripId") ?? "").trim();
  const paymentId = String(formData.get("paymentId") ?? "").trim();
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există." };
  }

  const result = await cancelTestPaymentRecord(paymentId, trip.id, trip.date);
  if (!result.ok) {
    if (result.reason === "already") {
      return { error: "Plata este deja marcată Anulat." };
    }
    return { error: "Plata nu există." };
  }

  revalidatePath(`/drive/${trip.id}`);
  revalidatePath(`/trips/${trip.id}`);
  revalidatePath("/trips");
  revalidatePath("/admin");
  if (result.payment.subject === "ocazie") {
    revalidatePath(`/ocasie/${result.payment.subjectId}`);
  }
  refresh();
  return { error: null };
}

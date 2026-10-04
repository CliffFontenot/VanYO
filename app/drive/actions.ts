"use server";

import { refresh, revalidatePath } from "next/cache";
import { getDeparture } from "@/lib/departures";
import { commitDriveRun } from "@/lib/drive-run";
import { driveDeniedMessage } from "@/lib/drive-access";
import { cancelTestPaymentRecord } from "@/lib/payments";
import { saveRunningPhoneFix } from "@/lib/phone-fix";
import { isRunCode } from "@/lib/run";

export type RunFormState = {
  error: string | null;
};

export async function setTripRun(
  _previous: RunFormState,
  formData: FormData,
): Promise<RunFormState> {
  const tripId = String(formData.get("tripId") ?? "").trim();
  const denied = await driveDeniedMessage(tripId);
  if (denied) {
    return { error: denied };
  }

  const code = String(formData.get("run") ?? "").trim();
  if (!isRunCode(code)) {
    return { error: "Alege În curs sau Finalizată." };
  }

  const result = await commitDriveRun(tripId, code);
  if (!result.ok) {
    return { error: result.error };
  }
  if (result.changed) {
    refresh();
  }
  return { error: null };
}

export async function savePhonePosition(
  tripId: string,
  latitude: number,
  longitude: number,
): Promise<{ error: string | null; recordedAt: string | null }> {
  // A fix arrives every 15 seconds. Revalidating here would re-render the open drive page each time.
  return saveRunningPhoneFix({ tripId, latitude, longitude });
}

export type CancelPaymentState = {
  error: string | null;
};

export async function cancelTestPayment(
  _previous: CancelPaymentState,
  formData: FormData,
): Promise<CancelPaymentState> {
  const tripId = String(formData.get("tripId") ?? "").trim();
  const denied = await driveDeniedMessage(tripId);
  if (denied) {
    return { error: denied };
  }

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

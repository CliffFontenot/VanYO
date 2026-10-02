"use server";

import { refresh, revalidatePath } from "next/cache";
import { getDeparture } from "@/lib/departures";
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
): Promise<{ error: string | null }> {
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există." };
  }
  if (!isLatitude(latitude) || !isLongitude(longitude)) {
    return { error: "Locația telefonului nu este validă." };
  }
  const runs = await readRunStates();
  if (runForTrip(trip.id, trip.date, runs) !== "in-progress") {
    return { error: POSITION_NOT_RUNNING_ERROR };
  }

  // A fix arrives every 15 seconds. Revalidating here would re-render the open drive page each time.
  await writePhonePosition({
    tripId: trip.id,
    latitude,
    longitude,
  });
  return { error: null };
}

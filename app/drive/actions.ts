"use server";

import { refresh, revalidatePath } from "next/cache";
import { getDeparture } from "@/lib/departures";
import { isRunCode } from "@/lib/run";
import { saveRunState } from "@/lib/run-state";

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

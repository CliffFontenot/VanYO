"use server";

import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDeparture } from "@/lib/departures";
import {
  cleanOcasieName,
  cleanOcasieNote,
  isOcasiePinSource,
  parseHeadcount,
  roundStoredPin,
} from "@/lib/ocazie";
import { acceptOcasie, ignoreOcasie, saveOcasie } from "@/lib/ocasii";
import { POSITION_NOT_RUNNING_ERROR } from "@/lib/phone-position";
import { readRunStates, runForTrip } from "@/lib/run-state";

export type OcasieFormState = {
  error: string | null;
};

export async function createOcasie(
  _previous: OcasieFormState,
  formData: FormData,
): Promise<OcasieFormState> {
  const name = cleanOcasieName(String(formData.get("name") ?? ""));
  if (!name) {
    const raw = String(formData.get("name") ?? "").trim();
    return { error: raw ? "Numele este prea lung." : "Scrie numele." };
  }

  const headcount = parseHeadcount(String(formData.get("headcount") ?? "").trim());
  if (headcount === null) {
    return { error: "Alege între 1 și 8 persoane." };
  }

  const note = cleanOcasieNote(String(formData.get("note") ?? ""));
  if (!note) {
    const raw = String(formData.get("note") ?? "").trim();
    return { error: raw ? "Nota este prea lungă." : "Scrie o notă." };
  }

  const pinSource = String(formData.get("pinSource") ?? "");
  if (!isOcasiePinSource(pinSource)) {
    return { error: "Pinul nu este valid." };
  }

  const latitude = Number(formData.get("latitude"));
  const longitude = Number(formData.get("longitude"));
  if (pinSource === "phone" && !roundStoredPin(latitude, longitude)) {
    return { error: "Pinul nu este valid." };
  }

  const saved = await saveOcasie({
    name,
    headcount,
    note,
    latitude,
    longitude,
    pinSource,
  });
  redirect(`/ocasie/${saved.id}`);
}

export type OcasieDecisionState = {
  error: string | null;
};

export async function decideOcasie(
  _previous: OcasieDecisionState,
  formData: FormData,
): Promise<OcasieDecisionState> {
  const tripId = String(formData.get("tripId") ?? "").trim();
  const ocasieId = String(formData.get("ocazieId") ?? "").trim();
  const intent = String(formData.get("intent") ?? "").trim();
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { error: "Cursa nu există." };
  }

  const runs = await readRunStates();
  if (runForTrip(trip.id, trip.date, runs) !== "in-progress") {
    return { error: POSITION_NOT_RUNNING_ERROR };
  }

  if (intent !== "accept" && intent !== "ignore") {
    return { error: "Alege Acceptă sau Ignoră." };
  }

  const result =
    intent === "accept"
      ? await acceptOcasie(ocasieId, trip.id)
      : await ignoreOcasie(ocasieId, trip.id);
  if (result === "missing") {
    return { error: "Ocazia nu există." };
  }
  if (result === "closed") {
    return { error: "Ocazia nu mai este deschisă." };
  }
  if (result === "far") {
    return { error: "Ocazia nu este lângă coridor." };
  }

  revalidatePath(`/drive/${trip.id}`);
  revalidatePath(`/ocasie/${ocasieId}`);
  refresh();
  return { error: null };
}

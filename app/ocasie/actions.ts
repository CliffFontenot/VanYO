"use server";

import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { BRAND_NAME } from "@/lib/brand";
import { driveDeniedMessage } from "@/lib/drive-access";
import {
  cleanOcasieName,
  cleanOcasieNote,
  isOcasiePinSource,
  parseHeadcount,
  roundStoredPin,
} from "@/lib/ocazie";
import { getDeparture, tripSeatCapacity } from "@/lib/departures";
import { saveTestPayment, saveUnpaidCheckout } from "@/lib/payments";
import { ensureRiderKey } from "@/lib/rider-key";
import { openStripeCheckout } from "@/lib/stripe-checkout";
import { isStripeCheckoutEnabled } from "@/lib/stripe-mode";
import { acceptOcasie, ignoreOcasie, readOcasie, saveOcasie } from "@/lib/ocasii";
import { parsePaymentRon } from "@/lib/test-payment";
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
  const denied = await driveDeniedMessage(tripId);
  if (denied) {
    return { error: denied };
  }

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

export type OcasiePayState = {
  error: string | null;
  paid: boolean;
  /** Ticket fare, whole RON. */
  amountRon: number | null;
  /** Booking fee in bani. Null when nothing was charged. */
  feeBani: number | null;
  paidAt: string | null;
  receiptPath: string | null;
};

export async function payOcasie(
  previous: OcasiePayState,
  formData: FormData,
): Promise<OcasiePayState> {
  const ocasieId = String(formData.get("ocazieId") ?? "").trim();
  const amountRon = parsePaymentRon(String(formData.get("amountRon") ?? ""));
  if (amountRon === null) {
    return { ...previous, error: "Prețul trebuie să fie un număr întreg de RON." };
  }

  const request = await readOcasie(ocasieId);
  if (!request) {
    return { ...previous, error: "Ocazia nu există." };
  }
  if (request.status !== "accepted" || !request.acceptedTripId) {
    return { ...previous, error: "Ocazia nu este acceptată." };
  }

  const trip = await getDeparture(request.acceptedTripId);
  if (!trip) {
    return { ...previous, error: "Cursa nu există." };
  }
  const capacity = await tripSeatCapacity(trip.id);
  if (capacity === null) {
    return { ...previous, error: "Cursa nu există." };
  }

  const riderKey = await ensureRiderKey();
  if (await isStripeCheckoutEnabled()) {
    return payOcasieWithStripe(
      previous,
      request.id,
      request.headcount,
      trip.id,
      trip.date,
      amountRon,
      capacity,
      riderKey,
    );
  }

  const result = await saveTestPayment({
    subject: "ocazie",
    subjectId: request.id,
    tripId: trip.id,
    date: trip.date,
    amountRon,
    headcount: request.headcount,
    capacity,
    riderKey,
  });
  if (!result.ok) {
    return { ...previous, error: "Nu sunt destule locuri libere." };
  }

  revalidatePath(`/ocasie/${request.id}`);
  revalidatePath(`/trips/${trip.id}`);
  revalidatePath("/trips");
  revalidatePath(`/drive/${trip.id}`);
  revalidatePath("/admin");
  refresh();
  return {
    error: null,
    paid: true,
    amountRon: result.payment.amountRon,
    feeBani: result.payment.feeBani,
    paidAt: result.payment.paidAt,
    receiptPath: `/confirmare/${result.payment.id}`,
  };
}

async function payOcasieWithStripe(
  previous: OcasiePayState,
  ocasieId: string,
  headcount: number,
  tripId: string,
  date: string,
  amountRon: number,
  capacity: number,
  riderKey: string,
): Promise<OcasiePayState> {
  const draft = await saveUnpaidCheckout({
    subject: "ocazie",
    subjectId: ocasieId,
    tripId,
    date,
    amountRon,
    headcount,
    capacity,
    riderKey,
  });
  if (!draft.ok) {
    if (draft.reason === "paid" && draft.payment.paidAt) {
      return {
        error: null,
        paid: true,
        amountRon: draft.payment.amountRon,
        feeBani: draft.payment.feeBani,
        paidAt: draft.payment.paidAt,
        receiptPath: `/confirmare/${draft.payment.id}`,
      };
    }
    return { ...previous, error: "Nu sunt destule locuri libere." };
  }

  const opened = await openStripeCheckout({
    payment: draft.payment,
    productName: `Ocazie ${BRAND_NAME}`,
    cancelPath: `/ocasie/${ocasieId}?plata=anulata`,
  });
  if (!opened.ok) {
    return { ...previous, error: opened.message };
  }
  redirect(opened.url);
}

"use server";

import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { boardingForName, readBoardings, saveBoarding } from "@/lib/boardings";
import { getDeparture, tripSeatCapacity } from "@/lib/departures";
import { saveTestPayment, saveUnpaidCheckout } from "@/lib/payments";
import { openStripeCheckout } from "@/lib/stripe-checkout";
import { isStripeCheckoutEnabled } from "@/lib/stripe-mode";
import type { PhoneFix } from "@/lib/phone-position";
import { positionForTrip, readPositions } from "@/lib/positions";
import type { RunCode } from "@/lib/run";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { addRiderReport } from "@/lib/reports";
import { boardingStops } from "@/lib/route-stops";
import { isDelayChoice } from "@/lib/trip-status";
import { isStopId, type Trip } from "@/lib/trips";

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
  paid: boolean;
  amountRon: number | null;
  paidAt: string | null;
};

export async function joinTrip(
  _previous: JoinFormState,
  formData: FormData,
): Promise<JoinFormState> {
  const intent = String(formData.get("intent") ?? "join").trim();
  const tripId = String(formData.get("tripId") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const trip = await getDeparture(tripId);
  if (!trip) {
    return unpaid({ error: "Cursa nu există." });
  }
  if (!name) {
    return unpaid({ error: "Scrie numele." });
  }
  if (name.length > 60) {
    return unpaid({ error: "Numele este prea lung." });
  }
  if (intent === "pay") {
    if (await isStripeCheckoutEnabled()) {
      return payListedSeatWithStripe(trip, name);
    }
    return payListedSeat(trip, name);
  }
  if (intent !== "join") {
    return unpaid({ error: "Alege o acțiune." });
  }

  const stopId = String(formData.get("stopId") ?? "").trim();
  const allowed = boardingStops(trip.fromStopId, trip.toStopId).some((stop) => stop.id === stopId);
  if (!isStopId(stopId) || !allowed) {
    return unpaid({ error: "Alege oprirea de urcare." });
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
  return { error: null, saved: true, paid: false, amountRon: null, paidAt: null };
}

async function payListedSeatWithStripe(trip: Trip, name: string): Promise<JoinFormState> {
  const boardings = await readBoardings();
  const boarding = boardingForName(boardings, trip.id, trip.date, name);
  if (!boarding) {
    return unpaid({ error: "Mai întâi apasă Vin cu cursa asta." });
  }

  const capacity = await tripSeatCapacity(trip.id);
  if (capacity === null) {
    return unpaid({ error: "Cursa nu există." });
  }

  const draft = await saveUnpaidCheckout({
    subject: "boarding",
    subjectId: boarding.id,
    tripId: trip.id,
    date: trip.date,
    amountRon: trip.priceRon,
    headcount: 1,
    capacity,
  });
  if (!draft.ok) {
    if (draft.reason === "paid" && draft.payment.paidAt) {
      return {
        error: null,
        saved: true,
        paid: true,
        amountRon: draft.payment.amountRon,
        paidAt: draft.payment.paidAt,
      };
    }
    return unpaid({ error: "Nu sunt destule locuri libere." });
  }

  const opened = await openStripeCheckout({
    payment: draft.payment,
    productName: "Loc Drum Bun",
    cancelPath: `/trips/${trip.id}?plata=anulata`,
  });
  if (!opened.ok) {
    return unpaid({ error: opened.message });
  }
  redirect(opened.url);
}

async function payListedSeat(trip: Trip, name: string): Promise<JoinFormState> {
  const boardings = await readBoardings();
  const boarding = boardingForName(boardings, trip.id, trip.date, name);
  if (!boarding) {
    return unpaid({ error: "Mai întâi apasă Vin cu cursa asta." });
  }

  const capacity = await tripSeatCapacity(trip.id);
  if (capacity === null) {
    return unpaid({ error: "Cursa nu există." });
  }

  const result = await saveTestPayment({
    subject: "boarding",
    subjectId: boarding.id,
    tripId: trip.id,
    date: trip.date,
    amountRon: trip.priceRon,
    headcount: 1,
    capacity,
  });
  if (!result.ok) {
    return unpaid({ error: "Nu sunt destule locuri libere." });
  }

  revalidatePath(`/trips/${trip.id}`);
  revalidatePath("/trips");
  revalidatePath(`/drive/${trip.id}`);
  revalidatePath("/admin");
  refresh();
  return {
    error: null,
    saved: true,
    paid: true,
    amountRon: result.payment.amountRon,
    paidAt: result.payment.paidAt,
  };
}

function unpaid(input: { error: string }): JoinFormState {
  return { error: input.error, saved: false, paid: false, amountRon: null, paidAt: null };
}

export async function readPhonePosition(tripId: string): Promise<{
  fix: PhoneFix | null;
  runCode: RunCode | null;
}> {
  const trip = await getDeparture(tripId);
  if (!trip) {
    return { fix: null, runCode: null };
  }
  const [positions, runs] = await Promise.all([readPositions(), readRunStates()]);
  const position = positionForTrip(trip.id, positions);
  return {
    fix: position
      ? {
          latitude: position.latitude,
          longitude: position.longitude,
          recordedAt: position.recordedAt,
        }
      : null,
    runCode: runForTrip(trip.id, trip.date, runs),
  };
}

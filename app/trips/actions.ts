"use server";

import { refresh, revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { BRAND_NAME } from "@/lib/brand";
import { clientIp } from "@/lib/drive-access";
import { scheduleLocalityDemand } from "@/lib/demand";
import { todayInBucharest } from "@/lib/format";
import { localityById } from "@/lib/localities";
import { normalizeRomanianPhone } from "@/lib/phone-ro";
import { parseSearch } from "@/lib/search";
import { searchToken } from "@/lib/trip-match";
import { signUpForRoute, type WaitlistNoticeCode } from "@/lib/waitlist";
import { boardingForName, readBoardings, saveBoarding } from "@/lib/boardings";
import { ensureRiderKey } from "@/lib/rider-key";
import { referralForForm } from "@/lib/referral";
import { getDeparture, searchDepartures, tripSeatCapacity } from "@/lib/departures";
import { saveTestPayment, saveUnpaidCheckout } from "@/lib/payments";
import { createRideShareForRider } from "@/lib/ride-share";
import { RIDE_SHARE_CREATE_FAILED } from "@/lib/ride-share-public";
import { openStripeCheckout } from "@/lib/stripe-checkout";
import { isStripeCheckoutEnabled } from "@/lib/stripe-mode";
import type { PhoneFix } from "@/lib/phone-position";
import { positionForTrip, readPositions } from "@/lib/positions";
import type { RunCode } from "@/lib/run";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { addRiderReport } from "@/lib/reports";
import { shownStops } from "@/lib/route-stops";
import { fareFor } from "@/lib/segment-fares";
import { isDelayChoice } from "@/lib/trip-status";
import type { Trip } from "@/lib/trips";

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
  /** Ticket fare, whole RON. */
  amountRon: number | null;
  /** Booking fee in bani. Null when nothing was charged. */
  feeBani: number | null;
  paidAt: string | null;
  sharePath: string | null;
  shareUrl: string | null;
  shareError: string | null;
  receiptPath: string | null;
};

export async function joinTrip(
  _previous: JoinFormState,
  formData: FormData,
): Promise<JoinFormState> {
  const intent = String(formData.get("intent") ?? "join").trim();
  const tripId = String(formData.get("tripId") ?? "").trim();
  const date = String(formData.get("date") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const trip = await getDeparture(tripId);
  if (!trip || date !== trip.date) {
    return unpaid({ error: "Cursa nu există." });
  }
  if (!name) {
    return unpaid({ error: "Scrie numele." });
  }
  if (name.length > 60) {
    return unpaid({ error: "Numele este prea lung." });
  }
  const referralCode = await referralForForm(String(formData.get("ref") ?? ""));
  const riderKey = await ensureRiderKey();
  const chosen = chosenSegment(trip, formData);
  if (!chosen.ok) {
    return unpaid({ error: chosen.error });
  }
  if (intent === "pay") {
    if (await isStripeCheckoutEnabled()) {
      return payListedSeatWithStripe(trip, name, chosen.fromStopId, chosen.toStopId, referralCode, riderKey);
    }
    return payListedSeat(trip, name, chosen.fromStopId, chosen.toStopId, referralCode, riderKey);
  }
  if (intent !== "join") {
    return unpaid({ error: "Alege o acțiune." });
  }

  await saveBoarding({
    tripId: trip.id,
    date: trip.date,
    name,
    stopId: chosen.fromStopId,
    toStopId: chosen.toStopId,
    referralCode,
    riderKey,
  });
  revalidatePath(`/trips/${trip.id}`);
  revalidatePath("/trips");
  revalidatePath(`/drive/${trip.id}`);
  refresh();
  return {
    error: null,
    saved: true,
    paid: false,
    amountRon: null,
    feeBani: null,
    paidAt: null,
    receiptPath: null,
    ...(await shareFields(trip.id, trip.date, name)),
  };
}

async function payListedSeatWithStripe(
  trip: Trip,
  name: string,
  fromStopId: string,
  toStopId: string,
  referralCode: string | null,
  riderKey: string,
): Promise<JoinFormState> {
  const boardings = await readBoardings();
  const boarding = boardingForName(boardings, trip.id, trip.date, name);
  if (!boarding) {
    return unpaid({ error: "Mai întâi apasă Vin cu cursa asta." });
  }
  const saved = await saveBoarding({
    tripId: trip.id,
    date: trip.date,
    name,
    stopId: fromStopId,
    toStopId,
    referralCode,
    riderKey,
  });

  const capacity = await tripSeatCapacity(trip.id);
  if (capacity === null) {
    return unpaid({ error: "Cursa nu există." });
  }
  const fare = await fareFor(trip, fromStopId, toStopId);
  if (fare === null) {
    return unpaid({ error: "Coborârea trebuie să fie după urcare." });
  }

  const draft = await saveUnpaidCheckout({
    subject: "boarding",
    subjectId: saved.id,
    tripId: trip.id,
    date: trip.date,
    amountRon: fare,
    headcount: 1,
    capacity,
    referralCode,
    fromStopId,
    toStopId,
    riderKey,
  });
  if (!draft.ok) {
    if (draft.reason === "paid" && draft.payment.paidAt) {
      return {
        error: null,
        saved: true,
        paid: true,
        amountRon: draft.payment.amountRon,
        feeBani: draft.payment.feeBani,
        paidAt: draft.payment.paidAt,
        sharePath: null,
        shareUrl: null,
        shareError: null,
        receiptPath: `/confirmare/${draft.payment.id}`,
      };
    }
    return unpaid({ error: "Nu sunt destule locuri libere." });
  }

  const opened = await openStripeCheckout({
    payment: draft.payment,
    productName: `Loc ${BRAND_NAME}`,
    cancelPath: `/trips/${trip.id}?plata=anulata`,
  });
  if (!opened.ok) {
    return unpaid({ error: opened.message });
  }
  redirect(opened.url);
}

async function payListedSeat(
  trip: Trip,
  name: string,
  fromStopId: string,
  toStopId: string,
  referralCode: string | null,
  riderKey: string,
): Promise<JoinFormState> {
  const boardings = await readBoardings();
  const boarding = boardingForName(boardings, trip.id, trip.date, name);
  if (!boarding) {
    return unpaid({ error: "Mai întâi apasă Vin cu cursa asta." });
  }
  const saved = await saveBoarding({
    tripId: trip.id,
    date: trip.date,
    name,
    stopId: fromStopId,
    toStopId,
    referralCode,
    riderKey,
  });

  const capacity = await tripSeatCapacity(trip.id);
  if (capacity === null) {
    return unpaid({ error: "Cursa nu există." });
  }
  const fare = await fareFor(trip, fromStopId, toStopId);
  if (fare === null) {
    return unpaid({ error: "Coborârea trebuie să fie după urcare." });
  }

  const result = await saveTestPayment({
    subject: "boarding",
    subjectId: saved.id,
    tripId: trip.id,
    date: trip.date,
    amountRon: fare,
    headcount: 1,
    capacity,
    referralCode,
    fromStopId,
    toStopId,
    riderKey,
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
    feeBani: result.payment.feeBani,
    paidAt: result.payment.paidAt,
    sharePath: null,
    shareUrl: null,
    shareError: null,
    receiptPath: `/confirmare/${result.payment.id}`,
  };
}

async function shareFields(
  tripId: string,
  date: string,
  name: string,
): Promise<Pick<JoinFormState, "sharePath" | "shareUrl" | "shareError">> {
  try {
    const share = await createRideShareForRider({ tripId, date, name });
    if (!share.ok) {
      return { sharePath: null, shareUrl: null, shareError: share.message };
    }
    return { sharePath: share.path, shareUrl: share.url, shareError: null };
  } catch {
    return { sharePath: null, shareUrl: null, shareError: RIDE_SHARE_CREATE_FAILED };
  }
}

function chosenSegment(
  trip: Trip,
  formData: FormData,
): { ok: true; fromStopId: string; toStopId: string } | { ok: false; error: string } {
  const stops = shownStops(trip);
  const fromStopId = String(formData.get("stopId") ?? "").trim();
  const toStopId = String(formData.get("toStopId") ?? "").trim();
  const fromIndex = stops.findIndex((stop) => stop.id === fromStopId);
  if (fromIndex < 0 || fromIndex >= stops.length - 1) {
    return { ok: false, error: "Alege oprirea de urcare." };
  }
  const toIndex = stops.findIndex((stop) => stop.id === toStopId);
  if (toIndex < 0) {
    return { ok: false, error: "Alege unde cobori." };
  }
  if (toIndex <= fromIndex) {
    return { ok: false, error: "Coborârea trebuie să fie după urcare." };
  }
  return { ok: true, fromStopId, toStopId };
}

function unpaid(input: { error: string }): JoinFormState {
  return {
    error: input.error,
    saved: false,
    paid: false,
    amountRon: null,
    feeBani: null,
    paidAt: null,
    sharePath: null,
    shareUrl: null,
    shareError: null,
    receiptPath: null,
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOTE_MAX = 500;

export async function joinSearchWaitlist(formData: FormData): Promise<void> {
  const from = readField(formData, "from");
  const to = readField(formData, "to");
  const date = readField(formData, "date");
  const back = searchBack(from, to, date);

  if (readField(formData, "company_url").trim()) {
    redirect(`${back}&anunt=ok`);
  }

  const parsed = await parseSearch({ from, to, date });
  if (!parsed.ok || (parsed.from.kind !== "locality" && parsed.to.kind !== "locality")) {
    redirect(`${back}&anunt=fail`);
  }
  const trips = await searchDepartures(parsed.from, parsed.to, parsed.date, todayInBucharest(), { demand: false });
  if (trips.length > 0) {
    redirect(back);
  }

  const phoneRaw = readField(formData, "phone").trim();
  const emailRaw = readField(formData, "email").trim();
  if (!phoneRaw && !emailRaw) {
    redirect(`${back}&anunt=contact`);
  }

  let phone: string | null = null;
  if (phoneRaw) {
    phone = normalizeRomanianPhone(phoneRaw);
    if (!phone) {
      redirect(`${back}&anunt=phone`);
    }
  }

  let email: string | null = null;
  if (emailRaw) {
    email = emailRaw.toLowerCase();
    if (email.length > 120 || !EMAIL.test(email)) {
      redirect(`${back}&anunt=email`);
    }
  }

  const note = cleanWaitlistNote(readField(formData, "note"));
  if (note === "too-long") {
    redirect(`${back}&anunt=note`);
  }
  if (readField(formData, "consent") !== "yes") {
    redirect(`${back}&anunt=consent`);
  }

  const fromLocalityId = parsed.from.kind === "locality" ? (localityById(parsed.from.localityId ?? "")?.id ?? null) : null;
  const toLocalityId = parsed.to.kind === "locality" ? (localityById(parsed.to.localityId ?? "")?.id ?? null) : null;

  let code: WaitlistNoticeCode = "fail";
  try {
    const ip = await clientIp();
    const saved = await signUpForRoute({
      fromId: searchToken(parsed.from),
      toId: searchToken(parsed.to),
      fromLocalityId,
      toLocalityId,
      phone,
      email,
      note,
      ip,
    });
    code = saved;
    if (saved === "ok") {
      scheduleLocalityDemand({
        localityIds: [fromLocalityId, toLocalityId].filter((id): id is string => Boolean(id)),
        ip,
        day: todayInBucharest(),
      });
    }
  } catch (error) {
    unstable_rethrow(error);
    console.error("[waitlist] signup failed");
  }
  redirect(`${back}&anunt=${code}`);
}

function searchBack(from: string, to: string, date: string): string {
  const params = new URLSearchParams();
  if (from) {
    params.set("from", from);
  }
  if (to) {
    params.set("to", to);
  }
  if (date) {
    params.set("date", date);
  }
  const query = params.toString();
  return query ? `/trips?${query}` : "/trips?";
}

function readField(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function cleanWaitlistNote(raw: string): string | null | "too-long" {
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) {
    return null;
  }
  if (text.length > NOTE_MAX) {
    return "too-long";
  }
  return text;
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

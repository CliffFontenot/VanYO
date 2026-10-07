import { listCatalogTrips } from "@/lib/departures";
import { clockInBucharest, todayInBucharest } from "@/lib/format";
import { shownStops } from "@/lib/route-stops";
import type { Trip } from "@/lib/trips";

const NAME_LIMIT = 60;

export type RebookTarget = {
  againHref: string | null;
  returnHref: string | null;
};

/** Same stops forward, and the reverse pair. Name and seat count ride in the query. */
export async function rebookTargets(input: {
  fromStopId: string;
  toStopId: string;
  name: string;
  seats: number;
  excludeTripId?: string;
}): Promise<RebookTarget> {
  const name = cleanRebookName(input.name);
  const seats = cleanSeats(input.seats);
  if (!name || !input.fromStopId || !input.toStopId || input.fromStopId === input.toStopId) {
    return { againHref: null, returnHref: null };
  }
  const today = todayInBucharest();
  const clock = clockInBucharest();
  const trips = await listCatalogTrips(today);
  return rebookFromTrips(trips, { ...input, name, seats, today, clock });
}

export function rebookFromTrips(
  trips: readonly Trip[],
  input: {
    fromStopId: string;
    toStopId: string;
    name: string;
    seats: number;
    excludeTripId?: string;
    today?: string;
    clock?: string;
  },
): RebookTarget {
  const name = cleanRebookName(input.name);
  const seats = cleanSeats(input.seats);
  if (!name || !input.fromStopId || !input.toStopId || input.fromStopId === input.toStopId) {
    return { againHref: null, returnHref: null };
  }
  const today = input.today ?? todayInBucharest();
  const clock = input.clock ?? clockInBucharest();
  const again = pickTrip(trips, input.fromStopId, input.toStopId, seats, today, clock, input.excludeTripId);
  const back = pickTrip(trips, input.toStopId, input.fromStopId, seats, today, clock);
  return {
    againHref: again ? checkoutHref(again, input.fromStopId, input.toStopId, name, seats) : null,
    returnHref: back ? checkoutHref(back, input.toStopId, input.fromStopId, name, seats) : null,
  };
}

export function checkoutHref(
  trip: Trip,
  fromStopId: string,
  toStopId: string,
  name: string,
  seats: number,
): string {
  const params = new URLSearchParams();
  params.set("from", fromStopId);
  params.set("to", toStopId);
  params.set("nume", name);
  params.set("locuri", String(seats));
  return `/trips/${trip.id}?${params.toString()}`;
}

export function cleanRebookName(value: string): string {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > NAME_LIMIT) {
    return "";
  }
  return name;
}

export function cleanSeats(value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    return 1;
  }
  return Math.min(8, value);
}

function pickTrip(
  trips: readonly Trip[],
  fromStopId: string,
  toStopId: string,
  seats: number,
  today: string,
  clock: string,
  excludeTripId?: string,
): Trip | null {
  const matches = trips.filter(
    (trip) =>
      trip.listingStatus === "public" &&
      trip.seatsLeft >= seats &&
      isUpcoming(trip, today, clock) &&
      tripServes(trip, fromStopId, toStopId),
  );
  const next = matches.find((trip) => trip.id !== excludeTripId);
  if (next) {
    return next;
  }
  return matches[0] ?? null;
}

function isUpcoming(trip: Trip, today: string, clock: string): boolean {
  if (trip.date > today) {
    return true;
  }
  if (trip.date < today) {
    return false;
  }
  return trip.departsAt > clock;
}

function tripServes(trip: Trip, fromStopId: string, toStopId: string): boolean {
  const stops = shownStops(trip);
  const fromIndex = stops.findIndex((stop) => stop.id === fromStopId);
  const toIndex = stops.findIndex((stop) => stop.id === toStopId);
  return fromIndex >= 0 && toIndex > fromIndex;
}

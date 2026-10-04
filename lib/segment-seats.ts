import { PAID_STATUS, TEST_PAYMENT_LABEL } from "@/lib/test-payment";

/** A paid booking. Null ends mean "unknown": the seat occupies the whole trip. */
export type SeatHold = {
  fromStopId: string | null;
  toStopId: string | null;
  headcount: number;
};

type PaidRow = {
  tripId: string;
  date: string;
  status: string;
  label: string;
  subject: string;
  subjectId: string;
  headcount: number;
  fromStopId: string | null;
  toStopId: string | null;
};

type BoardingStop = {
  id: string;
  stopId: string;
  toStopId: string | null;
};

/**
 * Paid seats only, same statuses as the old whole-trip count.
 * A payment with no stops uses the boarding stop and rides to the end.
 * Without a boarding stop, it occupies the whole trip.
 */
export function seatHoldsForTrip(
  tripId: string,
  date: string,
  payments: readonly PaidRow[],
  boardings: readonly BoardingStop[],
): SeatHold[] {
  const boardingById = new Map(boardings.map((boarding) => [boarding.id, boarding]));
  const holds: SeatHold[] = [];
  for (const payment of payments) {
    if (payment.status !== PAID_STATUS || payment.label !== TEST_PAYMENT_LABEL) {
      continue;
    }
    if (payment.tripId !== tripId || payment.date !== date || payment.headcount < 1) {
      continue;
    }
    holds.push(holdFromPayment(payment, boardingById.get(payment.subjectId)));
  }
  return holds;
}

export function holdFromPayment(
  payment: {
    subject: string;
    fromStopId: string | null;
    toStopId: string | null;
    headcount: number;
  },
  boarding: BoardingStop | undefined,
): SeatHold {
  if (payment.fromStopId || payment.toStopId) {
    return {
      fromStopId: payment.fromStopId,
      toStopId: payment.toStopId,
      headcount: payment.headcount,
    };
  }
  if (payment.subject === "boarding" && boarding) {
    return {
      fromStopId: boarding.stopId,
      toStopId: boarding.toStopId,
      headcount: payment.headcount,
    };
  }
  return { fromStopId: null, toStopId: null, headcount: payment.headcount };
}

/**
 * Maximum paid headcount on the legs from `fromStopId` up to (not including) `toStopId`.
 * Null ends mean the whole trip. Returns null when the requested pair is not on the route.
 */
export function occupancyOn(
  stopIds: readonly string[],
  holds: readonly SeatHold[],
  fromStopId: string | null,
  toStopId: string | null,
): number | null {
  const legs = stopIds.length - 1;
  if (legs < 1) {
    return null;
  }
  const request = indexSpan(stopIds, fromStopId, toStopId, "reject");
  if (!request) {
    return null;
  }
  const load = new Array<number>(legs).fill(0);
  for (const hold of holds) {
    const span = indexSpan(stopIds, hold.fromStopId, hold.toStopId, "whole");
    if (!span) {
      continue;
    }
    for (let index = span.start; index < span.end; index += 1) {
      load[index] = (load[index] ?? 0) + hold.headcount;
    }
  }
  let max = 0;
  for (let index = request.start; index < request.end; index += 1) {
    const value = load[index] ?? 0;
    if (value > max) {
      max = value;
    }
  }
  return max;
}

export function seatsLeftOn(
  capacity: number,
  stopIds: readonly string[],
  holds: readonly SeatHold[],
  fromStopId: string | null,
  toStopId: string | null,
): number | null {
  const used = occupancyOn(stopIds, holds, fromStopId, toStopId);
  if (used === null) {
    return null;
  }
  return Math.max(0, capacity - used);
}

function indexSpan(
  stopIds: readonly string[],
  fromStopId: string | null,
  toStopId: string | null,
  unknown: "whole" | "reject",
): { start: number; end: number } | null {
  const last = stopIds.length - 1;
  if (last < 1) {
    return null;
  }
  let start = 0;
  if (fromStopId) {
    const index = stopIds.indexOf(fromStopId);
    if (index < 0 || index >= last) {
      if (unknown === "reject") {
        return null;
      }
      start = 0;
    } else {
      start = index;
    }
  }
  let end = last;
  if (toStopId) {
    const index = stopIds.indexOf(toStopId);
    if (index <= start) {
      if (unknown === "reject") {
        return null;
      }
      end = last;
    } else {
      end = index;
    }
  }
  return { start, end };
}

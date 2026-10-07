/**
 * VanYO booking fee, per seat, in bani. This is the only schedule.
 * Under 10 lei on the per-seat fare: 1 leu. Otherwise 2.49 lei.
 * Checkout adds the fee on top of the ticket fare. VanYO keeps the whole fee.
 * The driver's 3% is on the ticket fare only.
 */
export const BOOKING_FEE_LOW_BANI = 100;
export const BOOKING_FEE_STANDARD_BANI = 249;
export const BOOKING_FEE_LOW_FARE_RON = 10;
export const DRIVER_SHARE_RATE = 0.03;

export type ChargeBreakdown = {
  seats: number;
  fareBani: number;
  feeBani: number;
  totalBani: number;
};

export function bookingFeeBani(fareRon: number): number {
  if (!Number.isFinite(fareRon) || fareRon < BOOKING_FEE_LOW_FARE_RON) {
    return BOOKING_FEE_LOW_BANI;
  }
  return BOOKING_FEE_STANDARD_BANI;
}

/** Fee for one payment. Per-seat fare is the ticket total split across seats. */
export function paymentFeeBani(fareRon: number, headcount: number): number {
  const seats = seatCount(headcount);
  const perSeat = fareRon / seats;
  return bookingFeeBani(perSeat) * seats;
}

/** Ticket fare plus the booking fee. The server uses this for Stripe and the receipt. */
export function chargeBreakdown(fareRon: number, headcount: number): ChargeBreakdown {
  const seats = seatCount(headcount);
  const fareBani = Math.round(fareRon * 100);
  const feeBani = paymentFeeBani(fareRon, seats);
  return {
    seats,
    fareBani,
    feeBani,
    totalBani: fareBani + feeBani,
  };
}

/**
 * Driver share in bani: 3% of the ticket fare. The booking fee is not included.
 * Nothing in this app transfers or pays this out.
 */
export function driverShareBani(fareRon: number): number {
  if (!Number.isFinite(fareRon) || fareRon <= 0) {
    return 0;
  }
  return Math.round(fareRon * 100 * DRIVER_SHARE_RATE);
}

/** Estimated Stripe cost for one charge: 1.5% of the charged lei, plus 1 leu. */
export function stripeCostBani(amountRon: number): number {
  if (!Number.isFinite(amountRon) || amountRon <= 0) {
    return 100;
  }
  return Math.round(amountRon * 100 * 0.015) + 100;
}

/** Same estimate, from the amount Stripe actually charges, in bani. */
export function stripeCostForChargeBani(totalBani: number): number {
  if (!Number.isInteger(totalBani) || totalBani <= 0) {
    return 100;
  }
  return Math.round(totalBani * 0.015) + 100;
}

function seatCount(headcount: number): number {
  return Number.isInteger(headcount) && headcount >= 1 ? headcount : 1;
}

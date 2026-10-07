/**
 * VanYO booking fee, per seat, in bani.
 * Under 10 lei: 1 leu. Otherwise 2.49 lei.
 * The checkout still charges the ticket fare only. Receipts and the
 * validation stats use this schedule and do not add it to the Stripe amount.
 */
export const BOOKING_FEE_LOW_BANI = 100;
export const BOOKING_FEE_STANDARD_BANI = 249;
export const BOOKING_FEE_LOW_FARE_RON = 10;

export function bookingFeeBani(fareRon: number): number {
  if (!Number.isFinite(fareRon) || fareRon < BOOKING_FEE_LOW_FARE_RON) {
    return BOOKING_FEE_LOW_BANI;
  }
  return BOOKING_FEE_STANDARD_BANI;
}

/** Fee for one payment. Per-seat fare is the charged amount split across seats. */
export function paymentFeeBani(amountRon: number, headcount: number): number {
  const seats = Number.isInteger(headcount) && headcount >= 1 ? headcount : 1;
  const perSeat = amountRon / seats;
  return bookingFeeBani(perSeat) * seats;
}

/** Estimated Stripe cost for one charge: 1.5% of the charged lei, plus 1 leu. */
export function stripeCostBani(amountRon: number): number {
  if (!Number.isFinite(amountRon) || amountRon <= 0) {
    return 100;
  }
  return Math.round(amountRon * 100 * 0.015) + 100;
}

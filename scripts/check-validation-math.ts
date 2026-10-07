import assert from "node:assert/strict";
import {
  bookingFeeBani,
  chargeBreakdown,
  driverShareBani,
  paymentFeeBani,
  stripeCostBani,
  stripeCostForChargeBani,
} from "@/lib/booking-fee";
import { addDays, todayInBucharest } from "@/lib/format";
import { buildSnapshot, PLOIESTI_BUCHAREST_ROUTE } from "@/lib/validation-math";
import type { StatBooking } from "@/lib/validation-math";

assert.equal(bookingFeeBani(9), 100);
assert.equal(bookingFeeBani(10), 249);
assert.equal(bookingFeeBani(31), 249);
assert.equal(paymentFeeBani(8, 1), 100);
assert.equal(paymentFeeBani(31, 1), 249);
assert.equal(paymentFeeBani(16, 2), 200);
assert.equal(stripeCostBani(100), Math.round(100 * 100 * 0.015) + 100);
assert.equal(chargeBreakdown(31, 1).feeBani, 249);
assert.equal(chargeBreakdown(31, 1).totalBani, 3349);
assert.equal(chargeBreakdown(8, 1).feeBani, 100);
assert.equal(chargeBreakdown(8, 1).totalBani, 900);
assert.equal(chargeBreakdown(16, 2).feeBani, 200);
assert.equal(driverShareBani(31), 93);
assert.equal(driverShareBani(8), 24);
assert.equal(stripeCostForChargeBani(3349), Math.round(3349 * 0.015) + 100);

const today = "2026-10-07";
assert.equal(todayInBucharest(new Date(`${today}T10:00:00.000Z`)), today);

const bookings: StatBooking[] = [
  booking("ana", 2, 31),
  booking("ana", 10, 29),
  booking("bogdan", 40, 31),
  booking("corina", 50, 29),
  booking("corina", 20, 31),
];

const snapshot = buildSnapshot({
  bookings,
  runs: [],
  sessions: [],
  filter: PLOIESTI_BUCHAREST_ROUTE,
  granularity: "day",
  today,
  window: 28,
});

assert.equal(snapshot.repeatEligible, 2);
assert.equal(snapshot.repeaters, 1);
assert.equal(snapshot.stoppedAfter[0], 1);
assert.equal(snapshot.totals.gmvBani, (31 + 29 + 31) * 100 + 249 * 3);
assert.equal(snapshot.totals.feeBani, 249 * 3);
const legacy = buildSnapshot({
  bookings: [booking("legacy", 1, 31, 0)],
  runs: [],
  sessions: [],
  filter: PLOIESTI_BUCHAREST_ROUTE,
  granularity: "day",
  today,
  window: 28,
});
assert.equal(legacy.totals.feeBani, 0);
assert.equal(legacy.totals.gmvBani, 3100);
assert.equal(snapshot.rows.find((row) => row.key === addDays(today, -2))?.paidBookings, 1);
console.log("validation math ok");

function booking(riderId: string, daysAgo: number, amountRon: number, feeBani = paymentFeeBani(amountRon, 1)): StatBooking {
  const paidDay = addDays(today, -daysAgo);
  return {
    riderId,
    paidDay,
    amountRon,
    feeBani,
    headcount: 1,
    tripId: "sample-plo-buc-1805",
    tripDate: paidDay,
    fromCity: "ploiesti",
    toCity: "bucharest",
  };
}

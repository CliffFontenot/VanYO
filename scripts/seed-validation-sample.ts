/**
 * SAMPLE rows for the validation dashboard and a receipt.
 * Run after `npm run import-json`. Idempotent. Existing rows are left as they are.
 */
import { paymentFeeBani } from "@/lib/booking-fee";
import { addDays, todayInBucharest } from "@/lib/format";
import { closeDatabase, query } from "@/lib/db";

const ANA = "a".repeat(32);
const BOGDAN = "b".repeat(32);
const CORINA = "c".repeat(32);
const DAN = "d".repeat(32);
const ELENA = "e".repeat(32);
const FILIP = "f".repeat(32);

const PLO_BUC = "sample-plo-buc-1805";
const BUC_PLO = "sample-buc-plo-0715";
const PLO_FROM = "ploiesti-gara-de-sud";
const BUC_TO = "bucharest-militari";

type SeedBooking = {
  n: number;
  rider: string;
  name: string;
  daysAgo: number;
  tripId: string;
  from: string;
  to: string;
  amount: number;
};

async function main(): Promise<void> {
  const today = todayInBucharest();
  const trips = await query(
    (sql) => sql<{ id: string }[]>`SELECT id FROM trips WHERE id IN (${PLO_BUC}, ${BUC_PLO})`,
  );
  if (trips.length < 2) {
    throw new Error("Sample trips are missing. Run npm run import-json first.");
  }

  const bookings: SeedBooking[] = [
    { n: 1, rider: ANA, name: "SAMPLE Ana Ionescu", daysAgo: 2, tripId: PLO_BUC, from: PLO_FROM, to: BUC_TO, amount: 31 },
    { n: 2, rider: ANA, name: "SAMPLE Ana Ionescu", daysAgo: 10, tripId: BUC_PLO, from: BUC_TO, to: PLO_FROM, amount: 29 },
    { n: 3, rider: ANA, name: "SAMPLE Ana Ionescu", daysAgo: 25, tripId: PLO_BUC, from: PLO_FROM, to: BUC_TO, amount: 31 },
    { n: 4, rider: BOGDAN, name: "SAMPLE Bogdan Radu", daysAgo: 40, tripId: PLO_BUC, from: PLO_FROM, to: BUC_TO, amount: 31 },
    { n: 5, rider: CORINA, name: "SAMPLE Corina Dinu", daysAgo: 50, tripId: BUC_PLO, from: BUC_TO, to: PLO_FROM, amount: 29 },
    { n: 6, rider: CORINA, name: "SAMPLE Corina Dinu", daysAgo: 20, tripId: PLO_BUC, from: PLO_FROM, to: BUC_TO, amount: 31 },
    { n: 7, rider: DAN, name: "SAMPLE Dan Enache", daysAgo: 60, tripId: PLO_BUC, from: PLO_FROM, to: BUC_TO, amount: 31 },
    { n: 8, rider: DAN, name: "SAMPLE Dan Enache", daysAgo: 40, tripId: BUC_PLO, from: BUC_TO, to: PLO_FROM, amount: 29 },
    { n: 9, rider: DAN, name: "SAMPLE Dan Enache", daysAgo: 21, tripId: PLO_BUC, from: PLO_FROM, to: BUC_TO, amount: 31 },
    { n: 10, rider: ELENA, name: "SAMPLE Elena Marin", daysAgo: 8, tripId: BUC_PLO, from: BUC_TO, to: PLO_FROM, amount: 29 },
    { n: 11, rider: FILIP, name: "SAMPLE Filip Stan", daysAgo: 1, tripId: PLO_BUC, from: PLO_FROM, to: BUC_TO, amount: 8 },
  ];

  for (const booking of bookings) {
    const day = addDays(today, -booking.daysAgo);
    const id = hexId("pay", booking.n);
    const boardingId = hexId("board", booking.n);
    const paidAt = `${day}T10:00:00.000Z`;
    await query(
      (sql) => sql`
        INSERT INTO boardings (
          id, trip_id, trip_date, name, name_key, stop_id, to_stop_id, source, reported_at, rider_key
        ) VALUES (
          ${boardingId}, ${booking.tripId}, ${day}, ${booking.name},
          ${booking.name.toLocaleLowerCase("ro-RO")}, ${booking.from}, ${booking.to},
          ${"rider"}, ${paidAt}, ${booking.rider}
        )
        ON CONFLICT (trip_id, trip_date, name_key) DO NOTHING
      `,
    );
    await query(
      (sql) => sql`
        INSERT INTO payments (
          id, label, subject, subject_id, trip_id, trip_date, amount_ron, fee_bani, headcount,
          status, paid_at, cancelled_at, stripe_session_id, from_stop_id, to_stop_id, rider_key
        ) VALUES (
          ${id}, ${"TEST"}, ${"boarding"}, ${boardingId}, ${booking.tripId}, ${day},
          ${booking.amount}, ${paymentFeeBani(booking.amount, 1)}, ${1}, ${"Achitat (test)"}, ${paidAt}, ${null}, ${null},
          ${booking.from}, ${booking.to}, ${booking.rider}
        )
        ON CONFLICT (id) DO NOTHING
      `,
    );
    await query(
      (sql) => sql`
        INSERT INTO run_states (id, trip_id, trip_date, code, source, updated_at)
        VALUES (
          ${`run-sample-${booking.n}`}, ${booking.tripId}, ${day}, ${"finished"},
          ${"operator"}, ${paidAt}
        )
        ON CONFLICT (id) DO NOTHING
      `,
    );
  }

  const online = [
    { n: 1, driver: "sample-driver-ana", trip: PLO_BUC, daysAgo: 2, minutes: 75 },
    { n: 2, driver: "sample-driver-ion", trip: BUC_PLO, daysAgo: 2, minutes: 40 },
    { n: 3, driver: "sample-driver-ana", trip: PLO_BUC, daysAgo: 10, minutes: 90 },
    { n: 4, driver: "sample-driver-ion", trip: PLO_BUC, daysAgo: 1, minutes: null },
  ];
  for (const row of online) {
    const day = addDays(today, -row.daysAgo);
    const started = `${day}T07:00:00.000Z`;
    const ended = row.minutes === null ? null : new Date(Date.parse(started) + row.minutes * 60_000).toISOString();
    await query(
      (sql) => sql`
        INSERT INTO driver_activity (
          id, driver_id, trip_id, service_day, kind, started_at, ended_at, label
        ) VALUES (
          ${`act-sample-${row.n}`}, ${row.driver}, ${row.trip}, ${day},
          ${row.minutes === null ? "gps" : "online"}, ${started}, ${ended}, ${"SAMPLE"}
        )
        ON CONFLICT (id) DO NOTHING
      `,
    );
  }

  console.log(`SAMPLE validation rows are in. Receipt: /confirmare/${hexId("pay", 1)}`);
  console.log(`Device cookie vanyo_rider=${ANA}`);
}

function hexId(prefix: "pay" | "board", n: number): string {
  const tail = n.toString(16).padStart(12, "0");
  return `${prefix}-aaaaaaaa-aaaa-4aaa-8aaa-${tail}`;
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "seed failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });

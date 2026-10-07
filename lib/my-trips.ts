import { connection } from "next/server";
import { query } from "@/lib/db";
import { listCatalogTrips } from "@/lib/departures";
import { formatBani, formatBucharestDate, todayInBucharest } from "@/lib/format";
import { rebookFromTrips } from "@/lib/rebook";
import { isRiderKey } from "@/lib/rider-key";
import { stopName, SAMPLE_LABEL } from "@/lib/trips";
import { PAID_STATUS, isPaymentId } from "@/lib/test-payment";

export type MyTrip = {
  id: string;
  receiptPath: string;
  whenLabel: string;
  routeLabel: string;
  timeLabel: string;
  seats: number;
  amountLabel: string;
  riderName: string;
  sample: boolean;
  againHref: string | null;
  returnHref: string | null;
};

export async function listMyTrips(riderKey: string | null): Promise<MyTrip[]> {
  await connection();
  if (!riderKey || !isRiderKey(riderKey)) {
    return [];
  }
  const rows = await query(
    (sql) => sql<TripRow[]>`
      SELECT
        p.id, p.trip_id, p.trip_date, p.amount_ron, p.fee_bani, p.headcount, p.paid_at,
        p.from_stop_id, p.to_stop_id,
        COALESCE(b.name, o.name) AS rider_name,
        t.label AS trip_label, t.departs_at, t.from_stop_id AS trip_from, t.to_stop_id AS trip_to
      FROM payments p
      LEFT JOIN boardings b ON p.subject = ${"boarding"} AND b.id = p.subject_id
      LEFT JOIN ocasii o ON p.subject = ${"ocazie"} AND o.id = p.subject_id
      LEFT JOIN trips t ON t.id = p.trip_id
      WHERE p.rider_key = ${riderKey}
        AND p.status = ${PAID_STATUS}
        AND p.label = ${"TEST"}
      ORDER BY p.trip_date DESC, p.paid_at DESC
      LIMIT 40
    `,
  );
  const catalog = await listCatalogTrips(todayInBucharest());
  const names = await stopNames(
    rows.flatMap((row) => [row.from_stop_id, row.to_stop_id, row.trip_from, row.trip_to]),
  );
  return rows.map((row) => {
    const fromStopId = row.from_stop_id ?? row.trip_from ?? "";
    const toStopId = row.to_stop_id ?? row.trip_to ?? "";
    const name = (row.rider_name ?? "").trim();
    const seats = row.headcount >= 1 ? row.headcount : 1;
    const links =
      fromStopId && toStopId && name
        ? rebookFromTrips(catalog, {
            fromStopId,
            toStopId,
            name,
            seats,
            excludeTripId: row.trip_id,
          })
        : { againHref: null, returnHref: null };
    return {
      id: row.id,
      receiptPath: `/confirmare/${row.id}`,
      whenLabel: formatBucharestDate(row.trip_date),
      routeLabel: `${names.get(fromStopId) ?? "—"} → ${names.get(toStopId) ?? "—"}`,
      timeLabel: row.departs_at ?? "",
      seats,
      amountLabel: formatBani(row.amount_ron * 100 + (row.fee_bani ?? 0)),
      riderName: name,
      sample: row.trip_label === SAMPLE_LABEL,
      againHref: links.againHref,
      returnHref: links.returnHref,
    };
  });
}

/** Attach this device to a paid booking that does not have one yet. */
export async function claimRiderPayment(paymentId: string, riderKey: string): Promise<boolean> {
  if (!isPaymentId(paymentId) || !isRiderKey(riderKey)) {
    return false;
  }
  const rows = await query(
    (sql) => sql<{ id: string; subject: string; subject_id: string }[]>`
      UPDATE payments
      SET rider_key = ${riderKey}
      WHERE id = ${paymentId}
        AND status = ${PAID_STATUS}
        AND rider_key IS NULL
      RETURNING id, subject, subject_id
    `,
  );
  const claimed = rows[0];
  if (!claimed) {
    return false;
  }
  if (claimed.subject === "boarding") {
    await query(
      (sql) => sql`
        UPDATE boardings
        SET rider_key = ${riderKey}
        WHERE id = ${claimed.subject_id} AND rider_key IS NULL
      `,
    );
  }
  return true;
}

type TripRow = {
  id: string;
  trip_id: string;
  trip_date: string;
  amount_ron: number;
  fee_bani: number | null;
  headcount: number;
  paid_at: string | null;
  from_stop_id: string | null;
  to_stop_id: string | null;
  rider_name: string | null;
  trip_label: string | null;
  departs_at: string | null;
  trip_from: string | null;
  trip_to: string | null;
};

async function stopNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  if (unique.length === 0) {
    return names;
  }
  const rows = await query(
    (sql) => sql<{ id: string; name: string }[]>`
      SELECT id, name FROM stops WHERE id IN ${sql(unique)}
    `,
  );
  for (const row of rows) {
    names.set(row.id, row.name);
  }
  for (const id of unique) {
    if (!names.has(id)) {
      names.set(id, stopName(id));
    }
  }
  return names;
}

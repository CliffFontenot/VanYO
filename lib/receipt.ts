import { connection } from "next/server";
import { query } from "@/lib/db";
import { formatBani, formatBucharestDate, formatDateTimeRo, isIsoDate } from "@/lib/format";
import { rebookTargets } from "@/lib/rebook";
import { savePaymentCard } from "@/lib/payments";
import { cardBrandLabel, lookupTestCard } from "@/lib/stripe-card";
import { stopName } from "@/lib/trips";
import { PAID_STATUS, isPaymentId } from "@/lib/test-payment";
import { SAMPLE_LABEL } from "@/lib/catalog-shared";

export type ReceiptModel = {
  id: string;
  paidAtLabel: string;
  tripDateLabel: string;
  departsAt: string;
  arrivesAt: string;
  fromName: string;
  toName: string;
  boardName: string;
  alightName: string;
  operatorName: string | null;
  driverName: string | null;
  plate: string | null;
  seatsLabel: string;
  fareLabel: string;
  /** Null when this payment did not collect a booking fee. */
  feeLabel: string | null;
  totalLabel: string;
  methodLabel: string;
  stripeTestMode: boolean;
  sample: boolean;
  riderName: string;
  againHref: string | null;
  returnHref: string | null;
};

type PaymentJoin = {
  id: string;
  subject: string;
  subject_id: string;
  trip_id: string;
  trip_date: string;
  amount_ron: number;
  fee_bani: number | null;
  headcount: number;
  paid_at: string | null;
  stripe_session_id: string | null;
  from_stop_id: string | null;
  to_stop_id: string | null;
  card_brand: string | null;
  card_last4: string | null;
  rider_name: string | null;
};

type TripFace = {
  label: string;
  departs_at: string;
  arrives_at: string;
  from_stop_id: string;
  to_stop_id: string;
  operator_name: string | null;
  catalog_operator: string | null;
  driver_name: string | null;
  plate: string | null;
};

export async function readReceipt(paymentId: string): Promise<ReceiptModel | null> {
  await connection();
  if (!isPaymentId(paymentId)) {
    return null;
  }
  const rows = await query(
    (sql) => sql<PaymentJoin[]>`
      SELECT
        p.id, p.subject, p.subject_id, p.trip_id, p.trip_date, p.amount_ron, p.fee_bani, p.headcount,
        p.paid_at, p.stripe_session_id, p.from_stop_id, p.to_stop_id, p.card_brand, p.card_last4,
        CASE
          WHEN p.subject = ${"boarding"} THEN b.name
          WHEN p.subject = ${"ocazie"} THEN o.name
          ELSE NULL
        END AS rider_name
      FROM payments p
      LEFT JOIN boardings b ON p.subject = ${"boarding"} AND b.id = p.subject_id
      LEFT JOIN ocasii o ON p.subject = ${"ocazie"} AND o.id = p.subject_id
      WHERE p.id = ${paymentId} AND p.status = ${PAID_STATUS} AND p.label = ${"TEST"}
    `,
  );
  const payment = rows[0];
  if (!payment || !payment.paid_at || !isIsoDate(payment.trip_date)) {
    return null;
  }

  const face = await tripFace(payment.trip_id);
  const fromStopId = payment.from_stop_id ?? face?.from_stop_id ?? "";
  const toStopId = payment.to_stop_id ?? face?.to_stop_id ?? "";
  const names = await stopNames([fromStopId, toStopId, face?.from_stop_id ?? "", face?.to_stop_id ?? ""]);
  const card = await rememberedCard(payment);
  const riderName = cleanName(payment.rider_name);
  const seats = payment.headcount >= 1 ? payment.headcount : 1;
  const links =
    fromStopId && toStopId
      ? await rebookTargets({
          fromStopId,
          toStopId,
          name: riderName || "Călător",
          seats,
          excludeTripId: payment.trip_id,
        })
      : { againHref: null, returnHref: null };

  const collectedFee = collectedFeeBani(payment.fee_bani);
  const fareBani = payment.amount_ron * 100;
  const operatorName = blankToNull(face?.operator_name) ?? blankToNull(face?.catalog_operator);
  const driverName = blankToNull(face?.driver_name);
  const shownDriver = driverName && driverName !== operatorName ? driverName : null;

  return {
    id: payment.id,
    paidAtLabel: formatDateTimeRo(payment.paid_at),
    tripDateLabel: formatBucharestDate(payment.trip_date),
    departsAt: face?.departs_at ?? "—",
    arrivesAt: face?.arrives_at ?? "—",
    fromName: names.get(face?.from_stop_id ?? fromStopId) ?? "—",
    toName: names.get(face?.to_stop_id ?? toStopId) ?? "—",
    boardName: names.get(fromStopId) ?? "—",
    alightName: names.get(toStopId) ?? "—",
    operatorName,
    driverName: shownDriver,
    plate: blankToNull(face?.plate ?? null),
    seatsLabel: seats === 1 ? "1 loc" : `${seats} locuri`,
    fareLabel: formatBani(fareBani),
    feeLabel: collectedFee > 0 ? formatBani(collectedFee) : null,
    totalLabel: formatBani(fareBani + collectedFee),
    methodLabel: methodLabel(card, Boolean(payment.stripe_session_id)),
    stripeTestMode: Boolean(payment.stripe_session_id),
    sample: face?.label === SAMPLE_LABEL,
    riderName,
    againHref: links.againHref,
    returnHref: links.returnHref,
  };
}

async function rememberedCard(
  payment: PaymentJoin,
): Promise<{ brand: string | null; last4: string | null }> {
  if (payment.card_last4 && /^\d{4}$/.test(payment.card_last4)) {
    return { brand: payment.card_brand, last4: payment.card_last4 };
  }
  if (!payment.stripe_session_id) {
    return { brand: null, last4: null };
  }
  const looked = await lookupTestCard(payment.stripe_session_id);
  if (!looked) {
    return { brand: null, last4: null };
  }
  try {
    await savePaymentCard(payment.id, looked.brand, looked.last4);
  } catch {
    console.error("[receipt] card summary was not stored");
  }
  return looked;
}

function methodLabel(
  card: { brand: string | null; last4: string | null },
  stripe: boolean,
): string {
  if (card.last4) {
    return `${cardBrandLabel(card.brand)} · •••• ${card.last4}`;
  }
  if (stripe) {
    return "Card · TEST MODE";
  }
  return "Plată TEST în aplicație";
}

async function tripFace(tripId: string): Promise<TripFace | null> {
  const rows = await query(
    (sql) => sql<TripFace[]>`
      SELECT
        t.label, t.departs_at, t.arrives_at, t.from_stop_id, t.to_stop_id, t.operator_name,
        o.name AS catalog_operator, d.name AS driver_name, d.plate
      FROM trips t
      LEFT JOIN operators o ON o.id = t.operator_id
      LEFT JOIN drivers d ON d.id = t.driver_id
      WHERE t.id = ${tripId}
    `,
  );
  return rows[0] ?? null;
}

async function stopNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id) => id.length > 0))];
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

function collectedFeeBani(value: number | null): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

function cleanName(value: string | null): string {
  return (value ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
}

function blankToNull(value: string | null | undefined): string | null {
  const text = value?.trim() ?? "";
  return text.length > 0 ? text : null;
}

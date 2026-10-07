import { chargeBreakdown } from "@/lib/booking-fee";
import { BRAND_NAME } from "@/lib/brand";
import { formatBani } from "@/lib/format";

/** Ticket, VanYO fee, and total, shown before the rider pays. */
export function ChargeSummary({ fareRon, seats }: { fareRon: number; seats: number }) {
  const charge = chargeBreakdown(fareRon, seats);
  const seatLabel = charge.seats === 1 ? "× 1 loc" : `× ${charge.seats} locuri`;
  return (
    <div className="mt-3">
      <dl className="grid gap-2 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">Tarif bilet ({seatLabel})</dt>
          <dd className="font-semibold tabular-nums">{formatBani(charge.fareBani)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">Taxă de rezervare {BRAND_NAME}</dt>
          <dd className="font-semibold tabular-nums">{formatBani(charge.feeBani)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2 text-base">
          <dt className="font-semibold">Total</dt>
          <dd className="font-display font-extrabold tabular-nums text-brand-deep">{formatBani(charge.totalBani)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-sm leading-6 text-muted">
        Taxa de rezervare este 2,49 lei pe loc, sau 1 leu pe loc când tariful unui loc este sub 10 lei.
      </p>
    </div>
  );
}

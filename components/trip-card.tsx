import Link from "next/link";
import { RunLabel } from "@/components/run-label";
import { SampleBadge } from "@/components/sample-badge";
import { StatusPill } from "@/components/status-pill";
import { TripRoute } from "@/components/trip-route";
import { formatPeople, formatRon, formatSeats } from "@/lib/format";
import type { RunCode } from "@/lib/run";
import { RIDER_REPORT_NOTE, type TripStatus } from "@/lib/trip-status";
import type { Trip } from "@/lib/trips";

export function TripCard({
  trip,
  status,
  runCode,
  waiting,
  referralCode = null,
}: {
  trip: Trip;
  status: TripStatus;
  runCode: RunCode | null;
  waiting: { stopId: string; stopName: string; count: number }[];
  referralCode?: string | null;
}) {
  const params = new URLSearchParams();
  if (trip.segment) {
    params.set("from", trip.segment.fromToken);
    params.set("to", trip.segment.toToken);
  }
  if (referralCode) {
    params.set("ref", referralCode);
  }
  const query = params.toString();
  const href = query ? `/trips/${trip.id}?${query}` : `/trips/${trip.id}`;
  const priceRon = trip.segment?.priceRon ?? trip.priceRon;
  return (
    <article className="rounded-3xl border border-line bg-card p-4 shadow-[0_16px_36px_-30px_rgba(30,20,51,0.8)]">
      <Link href={href} className="block rounded-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <SampleBadge label={trip.label} />
            <StatusPill status={status} />
            <RunLabel code={runCode} />
          </div>
          <p className="inline-flex rounded-full bg-accent px-3 py-1 font-display font-extrabold tracking-tight text-2xl leading-none tabular-nums text-ink">
            {formatRon(priceRon)}
          </p>
        </div>
        <TripRoute trip={trip} />
        {trip.passNote ? <p className="mt-3 text-sm leading-6 break-words">{trip.passNote}</p> : null}
        <p className="mt-4 text-sm font-semibold">{trip.operator}</p>
        <p className="mt-1 inline-flex rounded-full bg-accent px-2.5 py-0.5 text-sm font-semibold text-ink">
          {formatSeats(trip.seatsLeft)}
        </p>
        {waiting.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1">
            {waiting.map((stop) => (
              <li key={stop.stopId} className="text-sm break-words">
                <span className="font-semibold">{stop.stopName}</span>
                <span className="text-muted"> · {formatPeople(stop.count)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {status.minutesLabel ? (
          <p className="mt-2 text-sm font-semibold tabular-nums">{status.minutesLabel}</p>
        ) : null}
        {status.riderReported ? (
          <p className="mt-1 text-sm leading-6 text-muted">{RIDER_REPORT_NOTE}</p>
        ) : null}
        <p className="mt-3 text-sm font-semibold text-brand">Detalii</p>
      </Link>
    </article>
  );
}

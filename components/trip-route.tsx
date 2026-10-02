import { formatDuration } from "@/lib/format";
import type { Trip } from "@/lib/trips";

export function TripRoute({ trip, large = false }: { trip: Trip; large?: boolean }) {
  const timeClassName = large
    ? "font-display text-3xl leading-none tabular-nums"
    : "font-display text-2xl leading-none tabular-nums";

  return (
    <div className="ml-1 border-l-2 border-gold/70 pl-4">
      <div className="relative">
        <span
          className={`absolute -left-[1.32rem] size-2.5 rounded-full bg-pine ${large ? "top-5" : "top-1"}`}
          aria-hidden="true"
        />
        {large ? (
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Plecare</p>
        ) : null}
        <div className="flex items-baseline justify-between gap-3">
          <time dateTime={`${trip.date}T${trip.departsAt}`} className={`${timeClassName} shrink-0`}>
            {large ? null : <span className="sr-only">Plecare </span>}
            {trip.departsAt}
          </time>
          <p className="text-right font-semibold leading-tight">{trip.fromStopName}</p>
        </div>
      </div>
      <p className="py-3 text-sm text-muted">{formatDuration(trip.durationMinutes)}</p>
      <div className="relative">
        <span
          className={`absolute -left-[1.32rem] size-2.5 rounded-full border-2 border-pine bg-card ${large ? "top-5" : "top-1"}`}
          aria-hidden="true"
        />
        {large ? (
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Sosire</p>
        ) : null}
        <div className="flex items-baseline justify-between gap-3">
          <time dateTime={`${trip.date}T${trip.arrivesAt}`} className={`${timeClassName} shrink-0`}>
            {large ? null : <span className="sr-only">Sosire </span>}
            {trip.arrivesAt}
          </time>
          <p className="text-right font-semibold leading-tight">{trip.toStopName}</p>
        </div>
      </div>
    </div>
  );
}

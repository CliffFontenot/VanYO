"use client";

import Link from "next/link";
import { AddTripForm } from "@/components/add-trip-form";
import { OperatorStatusForm } from "@/components/operator-status-form";
import { RunLabel } from "@/components/run-label";
import { SampleBadge } from "@/components/sample-badge";
import { StatusPill } from "@/components/status-pill";
import { TripLocationForm } from "@/components/trip-location-form";
import { formatDateRo, formatRon, formatSeats, formatTripCount } from "@/lib/format";
import type { RunCode } from "@/lib/run";
import { RIDER_REPORT_NOTE, type TripStatus } from "@/lib/trip-status";
import type { Trip } from "@/lib/trips";

export type AdminDeskRow = {
  trip: Trip;
  status: TripStatus;
  runCode: RunCode | null;
};

export function AdminDesk({ today, rows }: { today: string; rows: AdminDeskRow[] }) {
  return (
    <div className="mt-6">
      <section>
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Cursă nouă</h2>
        <div className="mt-4">
          <AddTripForm today={today} />
        </div>
      </section>
      <section className="mt-8">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Curse</h2>
        <p className="mt-3 text-sm font-semibold text-brand">{formatTripCount(rows.length)}</p>
        {rows.length === 0 ? (
          <p className="mt-4 text-sm leading-6">Nicio cursă.</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {rows.map(({ trip, status, runCode }) => (
              <li key={trip.id}>
                <article className="rounded-3xl border border-line bg-card p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <SampleBadge label={trip.label} />
                    <StatusPill status={status} />
                    <RunLabel code={runCode} />
                  </div>
                  <p className="mt-3 font-semibold">
                    {trip.fromStopName} → {trip.toStopName}
                  </p>
                  <p className="mt-1 text-sm text-muted capitalize">{formatDateRo(trip.date)}</p>
                  <p className="mt-1 text-sm tabular-nums">
                    <span className="sr-only">Plecare </span>
                    {trip.departsAt}
                    <span aria-hidden="true"> – </span>
                    <span className="sr-only">Sosire </span>
                    {trip.arrivesAt}
                  </p>
                  <p className="mt-2 text-sm font-semibold break-words">{trip.operator}</p>
                  <p className="mt-1 text-sm">
                    {formatRon(trip.priceRon)} · {formatSeats(trip.seatsLeft)}
                  </p>
                  {status.riderReported ? (
                    <p className="mt-2 text-sm leading-6 text-muted">
                      {status.minutesLabel ? (
                        <span className="font-semibold text-ink tabular-nums">
                          {status.minutesLabel}.{" "}
                        </span>
                      ) : null}
                      {RIDER_REPORT_NOTE}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                    <Link
                      href={`/trips/${trip.id}`}
                      className="text-sm font-semibold text-brand underline-offset-2 hover:underline"
                    >
                      Vezi cursa
                    </Link>
                    <Link
                      href={`/drive/${trip.id}`}
                      className="text-sm font-semibold text-brand underline-offset-2 hover:underline"
                    >
                      Condu cursa
                    </Link>
                  </div>
                  <OperatorStatusForm tripId={trip.id} date={trip.date} status={status} />
                  <TripLocationForm tripId={trip.id} locationUrl={trip.locationUrl} />
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

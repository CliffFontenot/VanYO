"use client";

import Link from "next/link";
import { CancelTestPaymentButton } from "@/components/cancel-test-payment";
import { LiveLocation } from "@/components/live-location";
import {
  AcceptedOcasiePayments,
  OcasieBoard,
  type AcceptedOcasieCard,
  type OpenOcasieCard,
} from "@/components/ocazie-board";
import { OperatorUnlock } from "@/components/operator-unlock";
import { PhoneTrackingNote, usePhoneTracking } from "@/components/phone-tracker";
import { RunForm } from "@/components/run-form";
import { RunLabel } from "@/components/run-label";
import { ScreenWake } from "@/components/screen-wake";
import { StatusPill } from "@/components/status-pill";
import { TestPaymentLine } from "@/components/test-payment-line";
import { formatClockRo, formatPeople } from "@/lib/format";
import type { RunCode } from "@/lib/run";
import type { ShownPaymentStatus } from "@/lib/test-payment";
import type { TripStatus } from "@/lib/trip-status";

export type DriveView = {
  id: string;
  fromStopName: string;
  toStopName: string;
  dateLabel: string;
  departsAt: string;
  arrivesAt: string;
  operator: string;
  locationUrl: string | null;
  runCode: RunCode | null;
  next: { finished: true } | { finished: false; stopName: string };
  waiting: {
    stopId: string;
    stopName: string;
    count: number;
    riders: {
      id: string;
      name: string;
      statusLabel: ShownPaymentStatus;
      amountRon: number | null;
      paidAt: string | null;
      paymentId: string | null;
    }[];
  }[];
  status: TripStatus;
  ocasieActive: boolean;
  openOcasii: OpenOcasieCard[];
  acceptedOcasii: AcceptedOcasieCard[];
};

export function DriveGate({ view }: { view: DriveView }) {
  return (
    <OperatorUnlock>
      <DriveDesk view={view} />
    </OperatorUnlock>
  );
}

function DriveWaiting({
  tripId,
  stops,
}: {
  tripId: string;
  stops: DriveView["waiting"];
}) {
  if (stops.length === 0) {
    return null;
  }

  return (
    <section className="mt-4 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display text-2xl leading-none text-pine-deep">Cine așteaptă</h2>
      <p className="mt-3 text-sm leading-6 text-muted">
        TEST · fără încasare. Anulat readuce locurile.
      </p>
      <ul className="mt-4 flex flex-col gap-4">
        {stops.map((stop) => (
          <li key={stop.stopId} className="min-w-0">
            <p className="font-semibold break-words">{stop.stopName}</p>
            <p className="mt-1 text-sm tabular-nums text-muted">{formatPeople(stop.count)}</p>
            {stop.riders.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-3">
                {stop.riders.map((rider) => (
                  <li key={rider.id} className="min-w-0">
                    <p className="text-sm break-words">{rider.name}</p>
                    <TestPaymentLine
                      statusLabel={rider.statusLabel}
                      amountRon={rider.amountRon}
                      paidAt={rider.paidAt}
                    />
                    {rider.paymentId ? (
                      <CancelTestPaymentButton tripId={tripId} paymentId={rider.paymentId} />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DriveDesk({ view }: { view: DriveView }) {
  const tracking = usePhoneTracking(view.id, view.runCode === "in-progress");

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={view.status} />
        {view.status.minutesLabel ? (
          <p className="text-sm font-semibold tabular-nums">{view.status.minutesLabel}</p>
        ) : null}
        <RunLabel code={view.runCode} />
      </div>
      <p className="mt-3 text-lg font-semibold break-words">
        {view.fromStopName} → {view.toStopName}
      </p>
      <p className="mt-1 text-sm text-muted capitalize">{view.dateLabel}</p>
      <p className="mt-1 text-sm tabular-nums">
        <span className="sr-only">Plecare </span>
        {view.departsAt}
        <span aria-hidden="true"> – </span>
        <span className="sr-only">Sosire </span>
        {view.arrivesAt}
      </p>
      <p className="mt-2 text-sm font-semibold break-words">{view.operator}</p>
      {tracking.active && tracking.lastSentAt ? (
        <p className="mt-4">
          <span className="block text-sm font-semibold tracking-wide text-gold uppercase">
            Ultima trimitere
          </span>
          <time
            dateTime={tracking.lastSentAt}
            className="mt-1 block font-display text-5xl leading-none text-pine-deep tabular-nums"
          >
            {formatClockRo(tracking.lastSentAt)}
          </time>
        </p>
      ) : null}
      <ScreenWake active={tracking.active} />

      <section className="mt-6 rounded-3xl border border-line bg-card p-4">
        {view.next.finished ? (
          <h2 className="font-display text-2xl leading-none text-pine-deep">Cursă finalizată</h2>
        ) : (
          <>
            <h2 className="font-display text-2xl leading-none text-pine-deep">
              Următoarea oprire
            </h2>
            <p className="mt-3 text-lg font-semibold break-words">{view.next.stopName}</p>
          </>
        )}
      </section>

      <DriveWaiting tripId={view.id} stops={view.waiting} />
      {view.ocasieActive ? (
        <OcasieBoard
          tripId={view.id}
          openOcasii={view.openOcasii}
          acceptedOcasii={view.acceptedOcasii}
        />
      ) : (
        <AcceptedOcasiePayments tripId={view.id} items={view.acceptedOcasii} framed />
      )}
      <RunForm
        tripId={view.id}
        runCode={view.runCode}
        onMarkInProgress={tracking.beginTracking}
      />
      <PhoneTrackingNote tracking={tracking} />
      <LiveLocation url={view.locationUrl} />
      <Link
        href={`/trips/${view.id}`}
        className="mt-4 inline-block text-sm font-semibold text-pine underline-offset-2 hover:underline"
      >
        Vezi cursa
      </Link>
    </div>
  );
}

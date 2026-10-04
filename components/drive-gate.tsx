"use client";

import { useState } from "react";
import { CancelTestPaymentButton } from "@/components/cancel-test-payment";
import { DriveMiniMap } from "@/components/drive-mini-map";
import { LiveLocation } from "@/components/live-location";
import {
  AcceptedOcasiePayments,
  OcasieBoard,
  type AcceptedOcasieCard,
  type OpenOcasieCard,
} from "@/components/ocazie-board";
import { OperatorUnlock } from "@/components/operator-unlock";
import { PhoneTrackingNote, usePhoneTracking } from "@/components/phone-tracker";
import { RunToggle } from "@/components/run-toggle";
import { RunLabel } from "@/components/run-label";
import { ScreenWake } from "@/components/screen-wake";
import { ReviewMark } from "@/components/review-mark";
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
    pending?: boolean;
    count: number;
    riders: {
      id: string;
      name: string;
      legLabel: string | null;
      statusLabel: ShownPaymentStatus;
      amountRon: number | null;
      paidAt: string | null;
      paymentId: string | null;
      stripeTestMode: boolean;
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
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Cine așteaptă</h2>
      <p className="mt-3 text-sm leading-6 text-muted">
        TEST · fără încasare. Anulat readuce locurile.
      </p>
      <ul className="mt-4 flex flex-col gap-4">
        {stops.map((stop) => (
          <li key={stop.stopId} className="min-w-0">
            <p className="font-semibold break-words">
              {stop.stopName}
              {stop.pending ? <ReviewMark /> : null}
            </p>
            <p className="mt-1 text-sm tabular-nums text-muted">{formatPeople(stop.count)}</p>
            {stop.riders.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-3">
                {stop.riders.map((rider) => (
                  <li key={rider.id} className="min-w-0">
                    <p className="text-sm break-words">{rider.name}</p>
                    {rider.legLabel ? <p className="text-sm break-words text-muted">{rider.legLabel}</p> : null}
                    <TestPaymentLine
                      statusLabel={rider.statusLabel}
                      amountRon={rider.amountRon}
                      paidAt={rider.paidAt}
                      stripeTestMode={rider.stripeTestMode}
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
  const [override, setOverride] = useState<{ code: RunCode; server: RunCode | null } | null>(null);
  const runCode = override && override.server === view.runCode ? override.code : view.runCode;
  const tracking = usePhoneTracking(view.id, runCode === "in-progress");

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={view.status} />
        {view.status.minutesLabel ? (
          <p className="text-sm font-semibold tabular-nums">{view.status.minutesLabel}</p>
        ) : null}
        <RunLabel code={runCode} />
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
          <span className="block text-sm font-semibold tracking-wide text-brand uppercase">
            Ultima trimitere
          </span>
          <time
            dateTime={tracking.lastSentAt}
            className="mt-1 block font-display font-extrabold tracking-tight text-5xl leading-none text-brand-deep tabular-nums"
          >
            {formatClockRo(tracking.lastSentAt)}
          </time>
        </p>
      ) : null}
      {tracking.active ? (
        <p
          role="note"
          className="mt-4 rounded-2xl border-2 border-accent bg-accent/30 px-4 py-3 text-sm font-semibold leading-6 text-ink"
        >
          Ține această pagină deschisă și ecranul aprins cât timp cursa este În curs. Dacă
          blochezi telefonul, schimbi aplicația sau pleci de pe pagină, GPS-ul se oprește.
        </p>
      ) : null}
      <ScreenWake active={tracking.active} />

      <section className="mt-6 rounded-3xl border border-line bg-card p-4">
        {view.next.finished ? (
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Cursă finalizată</h2>
        ) : (
          <>
            <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">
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
      <RunToggle
        tripId={view.id}
        runCode={runCode}
        onRunCode={(code) => {
          setOverride({ code, server: view.runCode });
        }}
        tracking={tracking}
      />
      <PhoneTrackingNote tracking={tracking} />
      <DriveMiniMap tracking={tracking} />
      {view.locationUrl ? (
        <LiveLocation url={view.locationUrl} />
      ) : tracking.active && tracking.permission === "granted" ? null : (
        <p className="mt-4 text-sm leading-6 text-muted">
          Niciun link extern de locație (opțional). GPS-ul telefonului pornește la În curs.
        </p>
      )}
      {/* A new tab keeps this page, and its GPS loop, alive. */}
      <a
        href={`/trips/${view.id}`}
        target="_blank"
        rel="noopener"
        className="mt-4 inline-block text-sm font-semibold text-brand underline underline-offset-2"
      >
        Vezi pagina călătorilor (filă nouă)
      </a>
      <p className="mt-1 text-xs leading-5 text-muted">
        GPS-ul merge doar cât timp această pagină rămâne deschisă.
      </p>
    </div>
  );
}

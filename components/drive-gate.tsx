"use client";

import Link from "next/link";
import { LiveLocation } from "@/components/live-location";
import { OcasieBoard, type AcceptedOcasieCard, type OpenOcasieCard } from "@/components/ocazie-board";
import { OperatorUnlock } from "@/components/operator-unlock";
import { PhoneTrackingNote, usePhoneTracking } from "@/components/phone-tracker";
import { RunForm } from "@/components/run-form";
import { RunLabel } from "@/components/run-label";
import { StatusPill } from "@/components/status-pill";
import { WaitingCounts } from "@/components/waiting-counts";
import type { RunCode } from "@/lib/run";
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
  waiting: { stopId: string; stopName: string; count: number; names: string[] }[];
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

      <WaitingCounts stops={view.waiting} showNames />
      {view.ocasieActive ? (
        <OcasieBoard
          tripId={view.id}
          openOcasii={view.openOcasii}
          acceptedOcasii={view.acceptedOcasii}
        />
      ) : null}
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

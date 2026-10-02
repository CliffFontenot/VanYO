import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DriveGate } from "@/components/drive-gate";
import { readBoardings, waitingForTrip } from "@/lib/boardings";
import { getDeparture } from "@/lib/departures";
import { formatDateRo } from "@/lib/format";
import {
  acceptedOcasiiForTrip,
  nearestLegLabel,
  openOcasiiForTrip,
  pinSourceLabel,
} from "@/lib/ocazie";
import { readOcasii } from "@/lib/ocasii";
import { readOperatorStatuses } from "@/lib/operator-status";
import { readRiderReports } from "@/lib/reports";
import { nextStop } from "@/lib/route-stops";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { statusForTrip } from "@/lib/trip-status";

type DrivePageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata(props: DrivePageProps): Promise<Metadata> {
  const { id } = await props.params;
  const trip = await getDeparture(id);
  if (!trip) {
    return { title: "Cursă negăsită" };
  }
  return { title: `Condu ${trip.fromStopName} – ${trip.toStopName}` };
}

export default async function DrivePage(props: DrivePageProps) {
  const { id } = await props.params;
  const trip = await getDeparture(id);
  if (!trip) {
    notFound();
  }

  const [boardings, reports, statuses, runs] = await Promise.all([
    readBoardings(),
    readRiderReports(),
    readOperatorStatuses(),
    readRunStates(),
  ]);
  const runCode = runForTrip(trip.id, trip.date, runs);
  const ocasieActive = runCode === "in-progress";
  const ocasii = ocasieActive ? await readOcasii() : [];
  const openOcasii = openOcasiiForTrip(ocasii, trip.id).map((request) => ({
    id: request.id,
    name: request.name,
    headcount: request.headcount,
    note: request.note,
    pinLabel: pinSourceLabel(request.pinSource),
    legLabel: nearestLegLabel(request.latitude, request.longitude),
  }));
  const acceptedOcasii = acceptedOcasiiForTrip(ocasii, trip.id).map((request) => ({
    id: request.id,
    name: request.name,
    headcount: request.headcount,
  }));

  return (
    <section>
      <Link
        href="/admin"
        className="text-sm font-semibold text-pine underline-offset-2 hover:underline"
      >
        Înapoi la administrare
      </Link>
      <p className="mt-4 text-sm font-semibold tracking-wide text-gold uppercase">Operator</p>
      <h1 className="mt-2 font-display text-4xl leading-none text-pine-deep">Condu cursa</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Același nume ca la administrare. La În curs, telefonul trimite locația.
      </p>
      <DriveGate
        key={trip.id}
        view={{
          id: trip.id,
          fromStopName: trip.fromStopName,
          toStopName: trip.toStopName,
          dateLabel: formatDateRo(trip.date),
          departsAt: trip.departsAt,
          arrivesAt: trip.arrivesAt,
          operator: trip.operator,
          locationUrl: trip.locationUrl,
          runCode,
          next: nextStop(trip.fromStopId, trip.toStopId, runCode),
          waiting: waitingForTrip(trip, boardings),
          status: statusForTrip(trip.id, trip.date, reports, statuses),
          ocasieActive,
          openOcasii,
          acceptedOcasii,
        }}
      />
    </section>
  );
}

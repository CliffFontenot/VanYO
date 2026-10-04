import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DaySheet } from "@/components/day-sheet";
import { DriveLockScreen, UnprotectedNotice } from "@/components/drive-lock";
import { PrintButton } from "@/components/print-button";
import { keptWaitingForTrip, readBoardings } from "@/lib/boardings";
import { getDriveDeparture } from "@/lib/departures";
import { readSignedDriverId, readTripDriveAccess } from "@/lib/drive-access";
import { formatBucharestDate, formatDateTimeRo } from "@/lib/format";
import { acceptedOcasiiForTrip } from "@/lib/ocazie";
import { readOcasii } from "@/lib/ocasii";
import { readOperatorStatuses } from "@/lib/operator-status";
import { readPayments } from "@/lib/payments";
import { driverPendingStopIds } from "@/lib/pickup-points";
import { positionForTrip, readPositions } from "@/lib/positions";
import { readRiderReports } from "@/lib/reports";
import { shownStops } from "@/lib/route-stops";
import { RUN_LABEL } from "@/lib/run";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { boardingFares } from "@/lib/segment-fares";
import { PAID_STATUS, UNPAID_STATUS, paidRecordFor, paidRonForTrip } from "@/lib/test-payment";
import { RIDER_REPORT_NOTE, statusForTrip } from "@/lib/trip-status";

type SheetPageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata(props: SheetPageProps): Promise<Metadata> {
  const { id } = await props.params;
  const access = await readTripDriveAccess(id);
  if (access === "locked") {
    return { title: "Foaia zilei" };
  }
  const trip = await getDriveDeparture(id);
  if (!trip) {
    return { title: "Cursă negăsită" };
  }
  return { title: `Foaie ${trip.fromStopName} – ${trip.toStopName}` };
}

export default async function DriveSheetPage(props: SheetPageProps) {
  const { id } = await props.params;
  const access = await readTripDriveAccess(id);
  if (access === "locked") {
    return (
      <DriveLockScreen
        kicker="Operator"
        title="Foaia zilei"
        lede="Introdu PIN-ul ca să deschizi pagina."
      />
    );
  }

  const trip = await getDriveDeparture(id);
  if (!trip) {
    notFound();
  }

  const [boardings, reports, statuses, runs, payments, ocasii, positions, signedDriverId] = await Promise.all([
    readBoardings(),
    readRiderReports(),
    readOperatorStatuses(),
    readRunStates(),
    readPayments(),
    readOcasii(),
    readPositions(),
    readSignedDriverId(),
  ]);
  const status = statusForTrip(trip.id, trip.date, reports, statuses);
  const runCode = runForTrip(trip.id, trip.date, runs);
  const position = positionForTrip(trip.id, positions);
  const stops = shownStops(trip);
  const [waitingRows, pendingIds] = await Promise.all([
    keptWaitingForTrip(trip, boardings),
    driverPendingStopIds(signedDriverId, [
      ...stops.map((stop) => stop.id),
      ...boardings
        .filter((boarding) => boarding.tripId === trip.id && boarding.date === trip.date)
        .map((boarding) => boarding.stopId),
    ]),
  ]);
  const fares = await boardingFares(trip, boardings);
  const waiting = waitingRows
    .map((stop) => ({
      stopId: stop.stopId,
      stopName: stop.stopName,
      pending: pendingIds.has(stop.stopId),
      riders: stop.riders.map((rider) => {
        const found = paidRecordFor(payments, "boarding", rider.id);
        const payment =
          found && found.tripId === trip.id && found.date === trip.date ? found : undefined;
        const fare = fares.get(rider.id);
        const legLabel = fare ? `${fare.fromName} → ${fare.toName}` : null;
        if (!payment) {
          return {
            id: rider.id,
            name: rider.name,
            legLabel,
            statusLabel: UNPAID_STATUS,
            amountRon: fare?.priceRon ?? trip.priceRon,
            stripeTestMode: false,
          };
        }
        return {
          id: rider.id,
          name: rider.name,
          legLabel,
          statusLabel: PAID_STATUS,
          amountRon: payment.amountRon,
          stripeTestMode: payment.stripeSessionId !== null,
        };
      }),
    }))
    .filter((stop) => stop.riders.length > 0);
  const accepted = acceptedOcasiiForTrip(ocasii, trip.id).map((request) => {
    const found = paidRecordFor(payments, "ocazie", request.id);
    const payment =
      found && found.tripId === trip.id && found.date === trip.date ? found : undefined;
    if (!payment) {
      return {
        id: request.id,
        name: request.name,
        headcount: request.headcount,
        statusLabel: UNPAID_STATUS,
        amountRon: null,
        stripeTestMode: false,
      };
    }
    return {
      id: request.id,
      name: request.name,
      headcount: request.headcount,
      statusLabel: PAID_STATUS,
      amountRon: payment.amountRon,
      stripeTestMode: payment.stripeSessionId !== null,
    };
  });

  return (
    <section>
      <Link
        href={`/drive/${trip.id}`}
        className="no-print text-sm font-semibold text-brand underline-offset-2 hover:underline print:hidden"
      >
        Înapoi la cursă
      </Link>
      {access === "unprotected" ? <UnprotectedNotice /> : null}
      <PrintButton />
      <DaySheet
        view={{
          label: trip.label,
          fromStopName: trip.fromStopName,
          toStopName: trip.toStopName,
          dateLabel: formatBucharestDate(trip.date),
          departsAt: trip.departsAt,
          arrivesAt: trip.arrivesAt,
          operator: trip.operator,
          stops: stops.map((stop) => ({
            id: stop.id,
            name: stop.name,
            pending: pendingIds.has(stop.id),
          })),
          statusLabel: status.label,
          minutesLabel: status.minutesLabel,
          riderNote: status.riderReported ? RIDER_REPORT_NOTE : null,
          runLabel: runCode ? RUN_LABEL[runCode] : "Neîncepută",
          gpsLabel: position ? formatDateTimeRo(position.recordedAt) : "Nicio poziție trimisă",
          waiting,
          accepted,
          paidRon: paidRonForTrip(payments, trip.id, trip.date),
        }}
      />
    </section>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DriveGate } from "@/components/drive-gate";
import { PushToggle } from "@/components/push-toggle";
import { DriveLinks } from "@/components/drive-links";
import { DriveLockScreen, UnprotectedNotice } from "@/components/drive-lock";
import { ReviewMark } from "@/components/review-mark";
import { TestModeBadge } from "@/components/test-badge";
import { keptWaitingForTrip, readBoardings } from "@/lib/boardings";
import { getDriveDeparture } from "@/lib/departures";
import { readSignedDriverId, readTripDriveAccess } from "@/lib/drive-access";
import { formatDateRo, formatRon } from "@/lib/format";
import {
  acceptedOcasiiForTrip,
  nearestLegLabel,
  openOcasiiForTrip,
  pinSourceLabel,
} from "@/lib/ocazie";
import { readOcasii } from "@/lib/ocasii";
import { readOperatorStatuses } from "@/lib/operator-status";
import { readPayments } from "@/lib/payments";
import { driverPendingStopIds } from "@/lib/pickup-points";
import { phoneOrigin } from "@/lib/phone-origin";
import { pushPublicConfig } from "@/lib/push";
import { readRiderReports } from "@/lib/reports";
import { nextListedStop, shownStops } from "@/lib/route-stops";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { boardingFares } from "@/lib/segment-fares";
import { PAID_STATUS, UNPAID_STATUS, paidRecordFor, paidRonForTrip } from "@/lib/test-payment";
import { statusForTrip } from "@/lib/trip-status";

type DrivePageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata(props: DrivePageProps): Promise<Metadata> {
  const { id } = await props.params;
  const access = await readTripDriveAccess(id);
  if (access === "locked") {
    return { title: "Condu cursa" };
  }
  const trip = await getDriveDeparture(id);
  if (!trip) {
    return { title: "Cursă negăsită" };
  }
  return { title: `Condu ${trip.fromStopName} – ${trip.toStopName}` };
}

export default async function DrivePage(props: DrivePageProps) {
  const { id } = await props.params;
  const access = await readTripDriveAccess(id);
  if (access === "locked") {
    return (
      <DriveLockScreen
        kicker="Operator"
        title="Condu cursa"
        lede="Introdu PIN-ul ca să deschizi pagina."
      />
    );
  }

  const trip = await getDriveDeparture(id);
  if (!trip) {
    notFound();
  }

  const [boardings, reports, statuses, runs, payments, ocasii, origin, signedDriverId] = await Promise.all([
    readBoardings(),
    readRiderReports(),
    readOperatorStatuses(),
    readRunStates(),
    readPayments(),
    readOcasii(),
    phoneOrigin(),
    readSignedDriverId(),
  ]);
  const listedStops = shownStops(trip);
  const [waitingRows, pendingIds] = await Promise.all([
    keptWaitingForTrip(trip, boardings),
    driverPendingStopIds(signedDriverId, [
      ...listedStops.map((stop) => stop.id),
      ...boardings
        .filter((boarding) => boarding.tripId === trip.id && boarding.date === trip.date)
        .map((boarding) => boarding.stopId),
    ]),
  ]);
  const runCode = runForTrip(trip.id, trip.date, runs);
  const ocasieActive = runCode === "in-progress";
  const openOcasii = ocasieActive
    ? openOcasiiForTrip(ocasii, trip.id).map((request) => ({
        id: request.id,
        name: request.name,
        headcount: request.headcount,
        note: request.note,
        pinLabel: pinSourceLabel(request.pinSource),
        legLabel: nearestLegLabel(request.latitude, request.longitude),
      }))
    : [];
  const acceptedOcasii = acceptedOcasiiForTrip(ocasii, trip.id).map((request) => {
    const found = paidRecordFor(payments, "ocazie", request.id);
    const payment = found && found.tripId === trip.id && found.date === trip.date ? found : undefined;
    if (!payment) {
      return {
        id: request.id,
        name: request.name,
        headcount: request.headcount,
        statusLabel: UNPAID_STATUS,
        amountRon: null,
        paidAt: null,
        paymentId: null,
        stripeTestMode: false,
      };
    }
    return {
      id: request.id,
      name: request.name,
      headcount: request.headcount,
      statusLabel: PAID_STATUS,
      amountRon: payment.amountRon,
      paidAt: payment.paidAt,
      paymentId: payment.id,
      stripeTestMode: payment.stripeSessionId !== null,
    };
  });
  const fares = await boardingFares(trip, boardings);
  const waiting = waitingRows.map((stop) => ({
    stopId: stop.stopId,
    stopName: stop.stopName,
    pending: pendingIds.has(stop.stopId),
    count: stop.count,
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
          paidAt: null,
          paymentId: null,
          stripeTestMode: false,
        };
      }
      return {
        id: rider.id,
        name: rider.name,
        legLabel,
        statusLabel: PAID_STATUS,
        amountRon: payment.amountRon,
        paidAt: payment.paidAt,
        paymentId: payment.id,
        stripeTestMode: payment.stripeSessionId !== null,
      };
    }),
  }));

  return (
    <section>
      <Link
        href="/admin"
        className="text-sm font-semibold text-brand underline-offset-2 hover:underline"
      >
        Înapoi la administrare
      </Link>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold tracking-wide text-brand uppercase">Operator</p>
        {signedDriverId ? (
          <nav className="flex gap-3">
            <Link
              href="/sofer/rute"
              className="text-sm font-semibold text-brand underline underline-offset-2 hover:underline"
            >
              Puncte de îmbarcare
            </Link>
            <Link
              href="/sofer/autocolante"
              className="text-sm font-semibold text-brand underline underline-offset-2 hover:underline"
            >
              Autocolante
            </Link>
          </nav>
        ) : null}
      </div>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Condu cursa</h1>
      {trip.listingStatus === "pending" ? (
        <p className="mt-3 rounded-2xl border border-accent bg-accent/30 px-4 py-3 text-sm font-semibold leading-6 text-ink">
          Cursa așteaptă aprobarea. Nu apare încă la căutare.
        </p>
      ) : trip.listingStatus === "rejected" ? (
        <p className="mt-3 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm font-semibold leading-6 text-danger">
          Cursa a fost respinsă.
        </p>
      ) : null}
      <p className="mt-3 text-sm leading-6 text-muted">
        Același nume ca la administrare. La În curs, telefonul trimite locația.
      </p>
      <p className="mt-2 text-sm leading-6 text-muted">
        Locația se oprește dacă ecranul se închide. Aplicația de telefon va repara asta.
      </p>
      {signedDriverId ? <PushToggle mode="driver" publicKey={pushPublicConfig()?.publicKey ?? null} /> : null}
      {access === "unprotected" ? <UnprotectedNotice /> : null}
      <DriveLinks
        riderUrl={`${origin}/trips/${trip.id}`}
        driveUrl={`${origin}/drive/${trip.id}`}
      />
      <section className="mt-6 rounded-3xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Încasări azi (test)</h2>
          <TestModeBadge />
        </div>
        <p className="mt-3 text-lg font-semibold text-brand tabular-nums">
          {formatRon(paidRonForTrip(payments, trip.id, trip.date))}
        </p>
        <p className="mt-1 text-sm leading-6 text-muted">
          TEST MODE. Suma este tariful biletelor Achitat (test). Taxa de rezervare VanYO nu intră
          aici. Cei 3% ai șoferului se calculează din tarif, nu din taxă. Anulat scoate suma și redă
          locurile. Nu se face rambursare în Stripe.
        </p>
      </section>
      <Link
        href={`/drive/${trip.id}/foaie`}
        className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl border border-line bg-card px-3 text-base font-semibold text-brand hover:bg-paper"
      >
        Foaia zilei
      </Link>
      <section className="mt-6 rounded-3xl border border-line bg-card p-4">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Opriri</h2>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
          {listedStops.map((stop) => (
            <li key={stop.id} className="break-words">
              {stop.name}
              {pendingIds.has(stop.id) ? <ReviewMark /> : null}
            </li>
          ))}
        </ol>
      </section>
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
          next: nextListedStop(
            listedStops.map((stop) => ({
              name: pendingIds.has(stop.id) ? `${stop.name} · în verificare` : stop.name,
            })),
            runCode,
          ),
          waiting,
          status: statusForTrip(trip.id, trip.date, reports, statuses),
          ocasieActive,
          openOcasii,
          acceptedOcasii,
        }}
      />
    </section>
  );
}

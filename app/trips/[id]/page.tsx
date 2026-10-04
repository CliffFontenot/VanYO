import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DelayReportForm } from "@/components/delay-report-form";
import { JoinTripForm } from "@/components/join-trip-form";
import { RememberReferral } from "@/components/remember-referral";
import { RunLabel } from "@/components/run-label";
import { SampleBadge } from "@/components/sample-badge";
import { StatusPill } from "@/components/status-pill";
import { TripPosition } from "@/components/trip-position";
import { TripRoute } from "@/components/trip-route";
import { WaitingCounts } from "@/components/waiting-counts";
import { readBoardings, waitingForTrip } from "@/lib/boardings";
import { getDeparture } from "@/lib/departures";
import { formatDateRo, formatRon, formatSeats } from "@/lib/format";
import { readOperatorStatuses } from "@/lib/operator-status";
import { currentInstant } from "@/lib/phone-position";
import { positionForTrip, readPositions } from "@/lib/positions";
import { readRiderReports } from "@/lib/reports";
import { shownStops } from "@/lib/route-stops";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { isStripeCheckoutEnabled } from "@/lib/stripe-mode";
import { normalizeReferralCode } from "@/lib/referral-code";
import { shareMetadata } from "@/lib/share-metadata";
import { readParam } from "@/lib/search";
import { RIDER_REPORT_NOTE, statusForTrip } from "@/lib/trip-status";

export async function generateMetadata(
  props: PageProps<"/trips/[id]">,
): Promise<Metadata> {
  const { id } = await props.params;
  const trip = await getDeparture(id);
  if (!trip) {
    return shareMetadata({
      title: "Cursă negăsită",
      description: "Cursa nu este pe Drum Bun.",
    });
  }
  const route = `${trip.fromStopName} → ${trip.toStopName}`;
  return shareMetadata({
    title: route,
    description: `${route}, ${formatDateRo(trip.date)}. Plecare ${trip.departsAt}, sosire ${trip.arrivesAt}. ${formatRon(trip.priceRon)}.`,
  });
}

export default async function TripDetailPage(props: PageProps<"/trips/[id]">) {
  const { id } = await props.params;
  const search = await props.searchParams;
  const paymentCancelled = search.plata === "anulata";
  const referralCode = normalizeReferralCode(readParam(search.ref));
  const stripeEnabled = await isStripeCheckoutEnabled();
  const [trip, reports, statuses, boardings, runs, positions] = await Promise.all([
    getDeparture(id),
    readRiderReports(),
    readOperatorStatuses(),
    readBoardings(),
    readRunStates(),
    readPositions(),
  ]);
  if (!trip) {
    notFound();
  }

  const status = statusForTrip(trip.id, trip.date, reports, statuses);
  const runCode = runForTrip(trip.id, trip.date, runs);
  const waiting = waitingForTrip(trip, boardings);
  const route = shownStops(trip);
  const stops = route.slice(0, -1);
  const resultsHref = `/trips?from=${trip.fromStopId}&to=${trip.toStopId}&date=${trip.date}`;

  return (
    <article>
      {referralCode ? <RememberReferral code={referralCode} /> : null}
      <Link
        href={resultsHref}
        className="text-sm font-semibold text-pine underline-offset-2 hover:underline"
      >
        Înapoi la curse
      </Link>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-4xl leading-none text-pine-deep">Cursă</h1>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={status} />
          {status.minutesLabel ? (
            <p className="text-sm font-semibold tabular-nums">{status.minutesLabel}</p>
          ) : null}
          <RunLabel code={runCode} />
          <SampleBadge label={trip.label} />
        </div>
      </div>
      <p className="mt-3 text-sm font-semibold tracking-wide text-muted uppercase">Opriri</p>
      <p className="mt-1 text-lg font-semibold">
        {route.map((stop) => stop.name).join(" → ")}
      </p>
      <p className="mt-1 text-muted capitalize">{formatDateRo(trip.date)}</p>
      {status.riderReported ? (
        <p className="mt-2 text-sm leading-6 text-muted">{RIDER_REPORT_NOTE}</p>
      ) : null}

      <div className="mt-6 rounded-3xl border border-line bg-card p-4">
        <TripRoute trip={trip} large />
        <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-4 text-sm">
          <div>
            <dt className="text-muted">Preț</dt>
            <dd className="mt-1 font-display text-2xl tabular-nums text-pine-deep">
              {formatRon(trip.priceRon)}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Locuri libere</dt>
            <dd className="mt-1 text-base font-semibold">{formatSeats(trip.seatsLeft)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted">Operator</dt>
            <dd className="mt-1 font-semibold">{trip.operator}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted">Stare</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
              <StatusPill status={status} />
              {status.minutesLabel ? (
                <span className="font-semibold tabular-nums">{status.minutesLabel}</span>
              ) : null}
              <RunLabel code={runCode} />
            </dd>
          </div>
        </dl>
      </div>

      <TripPosition
        key={trip.id}
        tripId={trip.id}
        locationUrl={trip.locationUrl}
        position={positionForTrip(trip.id, positions)}
        runCode={runCode}
        now={currentInstant()}
      />
      <WaitingCounts stops={waiting} />
      <JoinTripForm
        tripId={trip.id}
        tripDate={trip.date}
        priceRon={trip.priceRon}
        stops={stops.map((stop) => ({ id: stop.id, name: stop.name }))}
        stripeEnabled={stripeEnabled}
        paymentCancelled={paymentCancelled}
        referralCode={referralCode}
      />
      <p className="mt-4 rounded-2xl bg-gold/10 px-4 py-3 text-sm leading-6 text-ink">
        Acestea sunt date {trip.label}.{" "}
        {stripeEnabled
          ? "Plata Stripe este TEST MODE și nu este o încasare live."
          : "Plata din app este TEST și nu încasează bani."}
      </p>
      <DelayReportForm tripId={trip.id} />
      {/* The rider and driver links look alike; this gets the driver to /drive from here. */}
      <p className="mt-6 text-sm text-muted">
        Ești șoferul?{" "}
        <Link
          href={`/drive/${trip.id}`}
          className="font-semibold text-pine underline underline-offset-2"
        >
          Deschide pagina de condus
        </Link>
      </p>
    </article>
  );
}

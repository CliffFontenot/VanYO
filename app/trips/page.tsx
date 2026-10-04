import type { Metadata } from "next";
import Link from "next/link";
import { RememberReferral } from "@/components/remember-referral";
import { SearchForm } from "@/components/search-form";
import { TripCard } from "@/components/trip-card";
import { formatDateRo, formatTripCount, todayInBucharest } from "@/lib/format";
import { readBoardings, waitingForTrip } from "@/lib/boardings";
import { readOperatorStatuses } from "@/lib/operator-status";
import { normalizeReferralCode } from "@/lib/referral-code";
import { readRiderReports } from "@/lib/reports";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { loadListedTrips, searchCardFor } from "@/lib/search-card";
import { listPickerChoices, parseSearch, readParam, type SearchErrorCode } from "@/lib/search";
import { shareMetadata } from "@/lib/share-metadata";
import { statusForTrip } from "@/lib/trip-status";
import { searchToken } from "@/lib/trip-match";

export async function generateMetadata(props: PageProps<"/trips">): Promise<Metadata> {
  const params = await props.searchParams;
  const card = await searchCardFor(readParam(params.from), readParam(params.to), readParam(params.date));
  if (!card) {
    return {
      title: "Curse",
      description: "Curse de microbuz în România. Primele rute sunt pe coridorul București – Ploiești – Sinaia.",
    };
  }
  const image = `/og/cautare?from=${encodeURIComponent(card.from)}&to=${encodeURIComponent(card.to)}&date=${encodeURIComponent(card.date)}`;
  return shareMetadata({
    title: `${card.fromName} → ${card.toName}`,
    description: card.description,
    image: { url: image, alt: `${card.fromName} → ${card.toName}` },
  });
}

const SEARCH_ERRORS: Record<SearchErrorCode, string> = {
  missing: "Completează de unde, până unde și data.",
  "outside-corridor": "Alege un oraș din România.",
  "same-city": "Alege orașe diferite.",
  "bad-date": "Data nu este validă.",
};

export default async function TripsPage(props: PageProps<"/trips">) {
  const params = await props.searchParams;
  const parsed = await parseSearch({
    from: readParam(params.from),
    to: readParam(params.to),
    date: readParam(params.date),
  });
  const choices = await listPickerChoices();
  const today = todayInBucharest();
  const referralCode = normalizeReferralCode(readParam(params.ref));

  if (!parsed.ok) {
    return (
      <div>
        {referralCode ? <RememberReferral code={referralCode} /> : null}
        <h1 className="font-display text-4xl leading-none text-pine-deep">Curse</h1>
        <p role="alert" className="mt-4 text-sm font-medium text-danger">
          {SEARCH_ERRORS[parsed.code]}
        </p>
        <div className="mt-6">
          <SearchForm
            choices={choices}
            defaults={{
              from: parsed.from,
              to: parsed.to,
              date: parsed.date || today,
            }}
          />
        </div>
      </div>
    );
  }

  const [reports, statuses, trips, boardings, runs] = await Promise.all([
    readRiderReports(),
    readOperatorStatuses(),
    loadListedTrips(readParam(params.from), readParam(params.to), readParam(params.date)),
    readBoardings(),
    readRunStates(),
  ]);
  const changeHref = `/?from=${encodeURIComponent(searchToken(parsed.from))}&to=${encodeURIComponent(searchToken(parsed.to))}&date=${parsed.date}`;

  return (
    <div>
      {referralCode ? <RememberReferral code={referralCode} /> : null}
      <h1 className="font-display text-4xl leading-none text-pine-deep">Curse</h1>
      <p className="mt-3 text-lg font-semibold">
        {parsed.from.label} → {parsed.to.label}
      </p>
      <p className="mt-1 text-muted capitalize">{formatDateRo(parsed.date)}</p>
      <p className="mt-3 text-sm font-semibold text-pine">{formatTripCount(trips.length)}</p>
      <Link href={changeHref} className="mt-2 inline-block text-sm font-semibold text-pine underline-offset-2 hover:underline">
        Schimbă căutarea
      </Link>

      {trips.length === 0 ? (
        <div className="mt-6 rounded-3xl border border-line bg-card p-4">
          <h2 className="font-display text-2xl leading-none text-pine-deep">Nicio cursă</h2>
          <p className="mt-3 text-sm leading-6">Nu am găsit curse pentru această dată.</p>
        </div>
      ) : (
        <ul className="mt-6 flex flex-col gap-3">
          {trips.map((trip) => (
            <li key={trip.id}>
              <TripCard
                trip={trip}
                status={statusForTrip(trip.id, trip.date, reports, statuses)}
                runCode={runForTrip(trip.id, trip.date, runs)}
                waiting={waitingForTrip(trip, boardings)}
                referralCode={referralCode}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { PushToggle } from "@/components/push-toggle";
import { RememberReferral } from "@/components/remember-referral";
import { SearchForm } from "@/components/search-form";
import { TripCard } from "@/components/trip-card";
import { WaitlistForm } from "@/components/waitlist-form";
import { formatDateRo, formatTripCount, todayInBucharest } from "@/lib/format";
import { LOCALITY_CREDIT } from "@/lib/localities";
import { readBoardings, waitingForTrip } from "@/lib/boardings";
import { readOperatorStatuses } from "@/lib/operator-status";
import { pushPublicConfig } from "@/lib/push";
import { normalizeReferralCode } from "@/lib/referral-code";
import { readRiderReports } from "@/lib/reports";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { loadListedTrips, searchCardFor } from "@/lib/search-card";
import { listPickerChoices, localityToken, parseSearch, readParam, searchFieldValue, type SearchErrorCode } from "@/lib/search";
import { shareMetadata } from "@/lib/share-metadata";
import { statusForTrip } from "@/lib/trip-status";
import { searchToken, type SearchEnd } from "@/lib/trip-match";
import { WAITLIST_NOTICES, type WaitlistNoticeCode } from "@/lib/waitlist-public";

export async function generateMetadata(props: PageProps<"/trips">): Promise<Metadata> {
  const params = await props.searchParams;
  const card = await searchCardFor(
    readParam(params.from),
    readParam(params.to),
    readParam(params.date),
    readParam(params.fromId),
    readParam(params.toId),
  );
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

const SEARCH_ERRORS: Record<Exclude<SearchErrorCode, "ambiguous">, string> = {
  missing: "Completează de unde, până unde și data.",
  "outside-corridor": "Alege un oraș din România.",
  "same-city": "Alege orașe diferite.",
  "bad-date": "Data nu este validă.",
};

export default async function TripsPage(props: PageProps<"/trips">) {
  const params = await props.searchParams;
  const fromText = readParam(params.from);
  const toText = readParam(params.to);
  const fromId = readParam(params.fromId);
  const toId = readParam(params.toId);
  const dateText = readParam(params.date);
  const parsed = await parseSearch({
    from: fromText,
    to: toText,
    date: dateText,
    fromId,
    toId,
  });
  const choices = await listPickerChoices();
  const today = todayInBucharest();
  const referralCode = normalizeReferralCode(readParam(params.ref));

  if (!parsed.ok) {
    return (
      <div>
        {referralCode ? <RememberReferral code={referralCode} /> : null}
        <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Curse</h1>
        {parsed.code === "ambiguous" && parsed.choices && parsed.choiceField ? (
          <div className="mt-4">
            <p role="status" className="text-sm leading-6">
              Mai multe localități au acest nume. Alege județul.
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {parsed.choices.map((choice) => (
                <li key={choice.id}>
                  <Link
                    href={choiceHref(parsed.choiceField ?? "from", choice.id, parsed.from, parsed.to, parsed.date, referralCode)}
                    className="flex min-h-12 items-center rounded-xl border border-line bg-card px-3 text-base font-semibold break-words"
                  >
                    {choice.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p role="alert" className="mt-4 text-sm font-medium text-danger">
            {parsed.code === "ambiguous" ? "Mai multe localități au acest nume. Alege județul." : SEARCH_ERRORS[parsed.code]}
          </p>
        )}
        <div className="mt-6">
          <SearchForm
            choices={choices}
            defaults={{
              from: searchFieldValue(parsed.from, choices),
              to: searchFieldValue(parsed.to, choices),
              date: parsed.date || today,
              fromId: parsed.choiceField === "from" ? "" : localityToken(parsed.from),
              toId: parsed.choiceField === "to" ? "" : localityToken(parsed.to),
            }}
          />
        </div>
        <p className="mt-6 text-center text-sm text-muted">{LOCALITY_CREDIT}</p>
      </div>
    );
  }

  const [reports, statuses, trips, boardings, runs] = await Promise.all([
    readRiderReports(),
    readOperatorStatuses(),
    loadListedTrips(fromText, toText, dateText, fromId, toId),
    readBoardings(),
    readRunStates(),
  ]);
  const changeHref = `/?from=${encodeURIComponent(searchToken(parsed.from))}&to=${encodeURIComponent(searchToken(parsed.to))}&date=${parsed.date}`;

  return (
    <div>
      {referralCode ? <RememberReferral code={referralCode} /> : null}
      <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Curse</h1>
      <p className="mt-3 text-lg font-semibold">
        {parsed.from.label} → {parsed.to.label}
      </p>
      <p className="mt-1 text-muted capitalize">{formatDateRo(parsed.date)}</p>
      <p className="mt-3 text-sm font-semibold text-brand">{formatTripCount(trips.length)}</p>
      <Link href={changeHref} className="mt-2 inline-block text-sm font-semibold text-brand underline-offset-2 hover:underline">
        Schimbă căutarea
      </Link>

      {trips.length === 0 ? (
        <div>
          <div className="mt-6 rounded-3xl border border-line bg-card p-4">
            <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Nicio cursă</h2>
            <p className="mt-3 text-sm leading-6">Nu am găsit curse pentru această dată.</p>
          </div>
          {localityEnds(parsed.from, parsed.to).length > 0 ? (
            <>
              <WaitlistForm
                mode="search"
                fromId={searchToken(parsed.from)}
                toId={searchToken(parsed.to)}
                date={parsed.date}
                notice={readNotice(readParam(params.anunt))}
              />
              <RiderPush ends={localityEnds(parsed.from, parsed.to)} />
            </>
          ) : null}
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
      <p className="mt-6 text-center text-sm text-muted">{LOCALITY_CREDIT}</p>
    </div>
  );
}

function RiderPush({ ends }: { ends: SearchEnd[] }) {
  const config = pushPublicConfig();
  if (!config) {
    return null;
  }
  return (
    <div className="mt-2">
      {ends.map((end) => (
        <PushToggle
          key={end.localityId}
          mode="rider"
          publicKey={config.publicKey}
          localityId={end.localityId}
          detail={end.label}
        />
      ))}
    </div>
  );
}

function localityEnds(from: SearchEnd, to: SearchEnd): SearchEnd[] {
  const ends = [from, to].filter((end) => end.kind === "locality" && end.localityId);
  const seen = new Set<string>();
  return ends.filter((end) => {
    const id = end.localityId ?? "";
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  });
}

function readNotice(value: string): WaitlistNoticeCode | null {
  if (value in WAITLIST_NOTICES) {
    return value as WaitlistNoticeCode;
  }
  return null;
}

function choiceHref(
  field: "from" | "to",
  choiceId: string,
  from: string,
  to: string,
  date: string,
  referralCode: string | null,
): string {
  const params = new URLSearchParams();
  params.set("from", field === "from" ? choiceId : from);
  params.set("to", field === "to" ? choiceId : to);
  if (date) {
    params.set("date", date);
  }
  if (referralCode) {
    params.set("ref", referralCode);
  }
  return `/trips?${params.toString()}`;
}

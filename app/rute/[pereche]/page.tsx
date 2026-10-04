import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SampleBadge } from "@/components/sample-badge";
import { WaitlistForm } from "@/components/waitlist-form";
import { absoluteAppUrl } from "@/lib/app-origin";
import { BRAND_NAME } from "@/lib/brand";
import { formatDateRo, formatRon, formatSeats, todayInBucharest } from "@/lib/format";
import { parseRouteSlug, reversePair } from "@/lib/places";
import {
  groupDepartures,
  jsonLdScript,
  loadPairDepartures,
  pairEnds,
  routeStructuredData,
} from "@/lib/route-page";
import { readParam } from "@/lib/search";
import { OG_LOCALE, SITE_NAME } from "@/lib/share-metadata";
import type { Trip } from "@/lib/trips";
import { WAITLIST_NOTICES, type WaitlistNoticeCode } from "@/lib/waitlist-public";

type RoutePageProps = {
  params: Promise<{ pereche: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata(props: RoutePageProps): Promise<Metadata> {
  const { pereche } = await props.params;
  const pair = parseRouteSlug(pereche);
  if (!pair) {
    return { title: "Pagină negăsită" };
  }
  const today = todayInBucharest();
  const ends = pairEnds(pair);
  const trips = ends ? await loadPairDepartures(ends.from, ends.to, today) : [];
  const title = `Microbuz ${pair.from.name} – ${pair.to.name}: orare și prețuri | ${BRAND_NAME}`;
  const description = trips.length > 0
    ? `Orare, stații și prețuri în RON pentru microbuz ${pair.from.name} – ${pair.to.name}.`
    : `Încă nu avem curse pe ruta ${pair.from.name} – ${pair.to.name}. Lasă un telefon sau un e-mail și te anunțăm.`;
  const canonical = await absoluteAppUrl(`/rute/${pair.slug}`);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: SITE_NAME,
      locale: OG_LOCALE,
      type: "website",
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function RoutePairPage(props: RoutePageProps) {
  const { pereche } = await props.params;
  const pair = parseRouteSlug(pereche);
  if (!pair) {
    notFound();
  }
  const today = todayInBucharest();
  const ends = pairEnds(pair);
  const [trips, originUrl, search] = await Promise.all([
    ends ? loadPairDepartures(ends.from, ends.to, today) : Promise.resolve([]),
    absoluteAppUrl("/"),
    props.searchParams,
  ]);
  const days = groupDepartures(trips);
  const reverse = reversePair(pair);
  const origin = new URL(originUrl).origin;
  const served = trips.length > 0;
  const notice = served ? null : noticeCode(readParam(search.anunt));

  return (
    <article>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(routeStructuredData({ origin, pair, trips })),
        }}
      />
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Orare și prețuri</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-tight text-brand-deep">
        Microbuz {pair.from.name} – {pair.to.name}
      </h1>
      <nav aria-label="Firimituri" className="mt-4 text-sm">
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <li>
            <Link href="/" className="font-semibold text-brand">
              {BRAND_NAME}
            </Link>
          </li>
          <li aria-hidden="true" className="text-brand">
            /
          </li>
          <li>
            <Link href="/rute" className="font-semibold text-brand">
              Rute
            </Link>
          </li>
          <li aria-hidden="true" className="text-brand">
            /
          </li>
          <li className="text-muted">
            {pair.from.name} – {pair.to.name}
          </li>
        </ol>
      </nav>

      {served ? (
        <ServedRoute days={days} from={pair.from.id} to={pair.to.id} today={today} />
      ) : (
        <section>
          <h2 className="mt-6 font-display font-extrabold tracking-tight text-2xl leading-tight text-brand-deep">
            Încă nu avem curse pe această rută
          </h2>
          <WaitlistForm fromId={pair.from.id} toId={pair.to.id} notice={notice} />
          <Link
            href="/devino-sofer"
            className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl border border-brand text-base font-semibold text-brand"
          >
            Fii primul pe ruta ta
          </Link>
        </section>
      )}

      <Link
        href={`/rute/${reverse.slug}`}
        className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-line bg-card px-4 py-3 text-center text-base font-semibold text-brand"
      >
        Direcția inversă: {reverse.from.name} – {reverse.to.name}
      </Link>
    </article>
  );
}

function ServedRoute({
  days,
  from,
  to,
  today,
}: {
  days: { date: string; trips: Trip[] }[];
  from: string;
  to: string;
  today: string;
}) {
  if (days.length === 0) {
    return (
      <section className="mt-6">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-tight text-brand-deep">Următoarele 7 zile</h2>
        <p className="mt-3 text-sm leading-6">Nicio cursă în următoarele 7 zile.</p>
        <SearchLink from={from} to={to} date={today} />
      </section>
    );
  }

  return (
    <div className="mt-6 flex flex-col gap-6">
      {days.map((day) => (
        <section key={day.date}>
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-tight text-brand-deep capitalize">
            {formatDateRo(day.date)}
          </h2>
          <ul className="mt-3 flex flex-col gap-3">
            {day.trips.map((trip) => (
              <li key={trip.id}>
                <DepartureCard trip={trip} />
              </li>
            ))}
          </ul>
          <SearchLink from={from} to={to} date={day.date} />
        </section>
      ))}
    </div>
  );
}

function DepartureCard({ trip }: { trip: Trip }) {
  const fromName = trip.segment?.fromName ?? trip.fromStopName;
  const toName = trip.segment?.toName ?? trip.toStopName;
  const priceRon = trip.segment?.priceRon ?? trip.priceRon;
  const params = new URLSearchParams();
  if (trip.segment) {
    params.set("from", trip.segment.fromToken);
    params.set("to", trip.segment.toToken);
  }
  const query = params.toString();
  const href = query ? `/trips/${trip.id}?${query}` : `/trips/${trip.id}`;
  return (
    <article className="rounded-3xl border border-line bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <SampleBadge label={trip.label} />
        <p className="inline-flex rounded-full bg-accent px-3 py-1 font-display font-extrabold tracking-tight text-2xl leading-none tabular-nums text-ink">
          {formatRon(priceRon)}
        </p>
      </div>
      <p className="mt-3 text-lg font-semibold tabular-nums">
        <span className="sr-only">Plecare </span>
        {trip.departsAt}
        <span aria-hidden="true"> – </span>
        <span className="sr-only">Sosire </span>
        {trip.arrivesAt}
      </p>
      <p className="mt-3 text-sm">
        <span className="text-muted">Plecare </span>
        {fromName}
      </p>
      <p className="mt-1 text-sm">
        <span className="text-muted">Sosire </span>
        {toName}
      </p>
      <p className="mt-3 inline-flex rounded-full bg-accent px-2.5 py-0.5 text-sm font-semibold text-ink">
        {formatSeats(trip.seatsLeft)}
      </p>
      <p className="mt-1 text-sm font-semibold break-words">{trip.operator}</p>
      <Link href={href} className="mt-3 inline-flex min-h-12 items-center text-base font-semibold text-brand underline-offset-2 hover:underline">
        Detalii
      </Link>
    </article>
  );
}

function SearchLink({ from, to, date }: { from: string; to: string; date: string }) {
  return (
    <Link
      href={`/trips?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&date=${encodeURIComponent(date)}`}
      className="mt-3 inline-flex min-h-12 items-center text-base font-semibold text-brand underline-offset-2 hover:underline"
    >
      Vezi cursele
    </Link>
  );
}

function noticeCode(value: string): WaitlistNoticeCode | null {
  if (Object.hasOwn(WAITLIST_NOTICES, value)) {
    return value as WaitlistNoticeCode;
  }
  return null;
}

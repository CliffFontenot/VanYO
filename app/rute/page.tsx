import type { Metadata } from "next";
import Link from "next/link";
import { absoluteAppUrl } from "@/lib/app-origin";
import { popularUnservedPairs, servedPairs, type RoutePair } from "@/lib/places";
import { readParam } from "@/lib/search";
import { OG_LOCALE, SITE_NAME } from "@/lib/share-metadata";
import { WAITLIST_NOTICES, type WaitlistNoticeCode } from "@/lib/waitlist-public";

export async function generateMetadata(): Promise<Metadata> {
  const title = "Rute | Drum Bun";
  const description =
    "Rute de microbuz. Coridorul București, Ploiești și Sinaia are curse. Pe celelalte rute te poți înscrie.";
  const canonical = await absoluteAppUrl("/rute");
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

export default async function RoutesPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await props.searchParams;
  const notice = noticeCode(readParam(params.anunt));
  const served = servedPairs();
  const popular = groupByOrigin(popularUnservedPairs());

  return (
    <div>
      <p className="text-sm font-semibold tracking-wide text-gold uppercase">Rute</p>
      <h1 className="mt-2 font-display text-4xl leading-tight text-pine-deep">Rute de microbuz</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Coridorul București, Ploiești și Sinaia are orare. Pe restul rutelor te anunțăm când apare o cursă.
      </p>
      {notice ? (
        <p role="alert" className="mt-4 text-sm font-medium text-danger">
          {WAITLIST_NOTICES[notice].text}
        </p>
      ) : null}

      <section className="mt-6">
        <h2 className="font-display text-2xl leading-none text-pine-deep">Pe coridor</h2>
        <ul className="mt-4 flex flex-col gap-3">
          {served.map((pair) => (
            <li key={pair.slug}>
              <Link
                href={`/rute/${pair.slug}`}
                className="block rounded-3xl border border-line bg-card p-4"
              >
                <span className="block font-display text-2xl leading-tight text-pine-deep">
                  {pair.from.name} – {pair.to.name}
                </span>
                <span className="mt-2 block text-sm font-semibold text-pine">Orare și prețuri</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-2xl leading-none text-pine-deep">Rute populare</h2>
        <p className="mt-3 text-sm leading-6 text-muted">Încă nu avem curse pe aceste rute.</p>
        {popular.map((group) => (
          <div key={group.from.id} className="mt-5">
            <h3 className="text-sm font-semibold tracking-wide text-gold uppercase">{group.from.name}</h3>
            <ul className="mt-1">
              {group.pairs.map((pair) => (
                <li key={pair.slug}>
                  <Link
                    href={`/rute/${pair.slug}`}
                    className="flex min-h-12 items-center text-base font-semibold text-pine"
                  >
                    {pair.from.name} – {pair.to.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <Link
        href="/devino-sofer"
        className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-xl border border-pine text-base font-semibold text-pine"
      >
        Fii primul pe ruta ta
      </Link>
    </div>
  );
}

function noticeCode(value: string): WaitlistNoticeCode | null {
  if (value === "fail" || value === "contact" || value === "phone" || value === "email") {
    return value;
  }
  return null;
}

function groupByOrigin(pairs: RoutePair[]): { from: RoutePair["from"]; pairs: RoutePair[] }[] {
  const groups: { from: RoutePair["from"]; pairs: RoutePair[] }[] = [];
  for (const pair of pairs) {
    const last = groups[groups.length - 1];
    if (!last || last.from.id !== pair.from.id) {
      groups.push({ from: pair.from, pairs: [pair] });
    } else {
      last.pairs.push(pair);
    }
  }
  return groups;
}

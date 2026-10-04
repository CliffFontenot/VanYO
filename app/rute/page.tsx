import type { Metadata } from "next";
import Link from "next/link";
import { absoluteAppUrl } from "@/lib/app-origin";
import { BRAND_NAME } from "@/lib/brand";
import { popularPairs, type RoutePair } from "@/lib/places";
import { listServedPairs } from "@/lib/route-page";
import { readParam } from "@/lib/search";
import { OG_LOCALE, SITE_NAME } from "@/lib/share-metadata";
import { WAITLIST_NOTICES, type WaitlistNoticeCode } from "@/lib/waitlist-public";

export async function generateMetadata(): Promise<Metadata> {
  const title = `Rute | ${BRAND_NAME}`;
  const description =
    "Rute de microbuz în România. Primele rute sunt pe coridorul București – Ploiești – Sinaia. Pe cele fără curse te poți înscrie.";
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
  const served = await listServedPairs();
  const popular = groupByOrigin(popularPairs(new Set(served.map((pair) => pair.slug))));

  return (
    <div>
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Rute</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-tight text-brand-deep">Rute de microbuz</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Microbuze în România. Primele rute sunt pe coridorul București – Ploiești – Sinaia. Pe restul rutelor te anunțăm când apare o cursă.
      </p>
      {notice ? (
        <p role="alert" className="mt-4 text-sm font-medium text-danger">
          {WAITLIST_NOTICES[notice].text}
        </p>
      ) : null}

      {served.length > 0 ? (
        <section className="mt-6">
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Cu plecări</h2>
          <ul className="mt-4 flex flex-col gap-3">
            {served.map((pair) => (
              <li key={pair.slug}>
                <Link
                  href={`/rute/${pair.slug}`}
                  className="block rounded-3xl border border-line bg-card p-4"
                >
                  <span className="block font-display font-extrabold tracking-tight text-2xl leading-tight text-brand-deep">
                    {pair.from.name} – {pair.to.name}
                  </span>
                  <span className="mt-2 block text-sm font-semibold text-brand">Orare și prețuri</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-8">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Rute populare</h2>
        <p className="mt-3 text-sm leading-6 text-muted">Încă nu avem curse pe aceste rute.</p>
        {popular.map((group) => (
          <div key={group.from.id} className="mt-5">
            <h3 className="text-sm font-semibold tracking-wide text-brand uppercase">{group.from.name}</h3>
            <ul className="mt-1">
              {group.pairs.map((pair) => (
                <li key={pair.slug}>
                  <Link
                    href={`/rute/${pair.slug}`}
                    className="flex min-h-12 items-center text-base font-semibold text-brand"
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
        className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-xl border border-brand text-base font-semibold text-brand"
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

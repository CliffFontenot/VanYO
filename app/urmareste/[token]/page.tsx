import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { RideFollow } from "@/components/ride-follow";
import { RebookActions } from "@/components/rebook-actions";
import { followBookingLinks } from "@/lib/follow-links";
import { readPublicRide } from "@/lib/ride-share";
import { BRAND_NAME } from "@/lib/brand";
import { OG_HEIGHT, OG_LOCALE, OG_WIDTH, SITE_NAME } from "@/lib/share-metadata";

const FOLLOW_CARD = `Urmărește cursa pe ${BRAND_NAME}`;

export const metadata: Metadata = {
  title: "Urmărește cursa",
  description: FOLLOW_CARD,
  robots: { index: false, follow: false },
  openGraph: {
    title: FOLLOW_CARD,
    description: FOLLOW_CARD,
    siteName: SITE_NAME,
    locale: OG_LOCALE,
    type: "website",
    images: [{ url: "/og/urmareste", width: OG_WIDTH, height: OG_HEIGHT, alt: FOLLOW_CARD }],
  },
  twitter: {
    card: "summary_large_image",
    title: FOLLOW_CARD,
    description: FOLLOW_CARD,
  },
};

type FollowPageProps = {
  params: Promise<{ token: string }>;
};

export default async function FollowRidePage(props: FollowPageProps) {
  await connection();
  const { token } = await props.params;
  const [result, links] = await Promise.all([readPublicRide(token), followBookingLinks(token)]);
  if (!result.ok) {
    return (
      <article>
        <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Urmărește cursa</h1>
        <p role="alert" className="mt-4 text-base font-medium text-ink">
          {result.message}
        </p>
        {links.receiptPath ? (
          <p className="mt-4 text-sm">
            <Link href={links.receiptPath} className="font-semibold text-brand underline-offset-2 hover:underline">
              Confirmare de plată
            </Link>
          </p>
        ) : null}
        <RebookActions againHref={links.againHref} returnHref={links.returnHref} />
      </article>
    );
  }
  return (
    <RideFollow
      token={token}
      initial={result.view}
      receiptPath={links.receiptPath}
      againHref={links.againHref}
      returnHref={links.returnHref}
    />
  );
}

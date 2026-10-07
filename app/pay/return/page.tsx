import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { RideShareLinks } from "@/components/ride-share-links";
import { TestBadge, TestModeBadge } from "@/components/test-badge";
import { formatBani, formatDateTimeRo } from "@/lib/format";
import { createRideShareForBoarding } from "@/lib/ride-share";
import { RIDE_SHARE_CREATE_FAILED } from "@/lib/ride-share-public";
import { confirmStripeReturn } from "@/lib/stripe-checkout";

export const metadata: Metadata = {
  title: "Plată",
};

function oneParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

async function shareForVerifiedBoarding(boardingId: string): Promise<
  { ok: true; path: string; url: string | null } | { ok: false; message: string }
> {
  try {
    return await createRideShareForBoarding(boardingId);
  } catch {
    return { ok: false, message: RIDE_SHARE_CREATE_FAILED };
  }
}

export default async function PayReturnPage(props: {
  searchParams: Promise<{ session_id?: string | string[] }>;
}) {
  await connection();
  const params = await props.searchParams;
  const result = await confirmStripeReturn(oneParam(params.session_id));
  const share = result.paid && result.shareBoardingId ? await shareForVerifiedBoarding(result.shareBoardingId) : null;
  // Trip, drive, admin and ocasie pages are dynamic and read fresh data on every request,
  // so no revalidatePath here (Next.js forbids it during render).

  return (
    <article>
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Plată</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Întoarcere din Stripe</h1>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <TestBadge />
        <TestModeBadge />
      </div>
      <p className="mt-3 text-sm leading-6 text-muted">
        TEST MODE. Suma este verificată la Stripe. Browserul nu stabilește prețul.
      </p>
      {result.paid && result.chargedBani !== null && result.paidAt ? (
        <p role="status" className="mt-4 text-sm font-medium text-brand">
          Achitat (test) · {formatBani(result.chargedBani)} · {formatDateTimeRo(result.paidAt)}
        </p>
      ) : (
        <p role="alert" className="mt-4 text-sm font-medium text-danger">
          {result.message}
        </p>
      )}
      {result.paid && result.paymentId ? (
        <p className="mt-4 text-sm">
          <Link
            href={`/confirmare/${result.paymentId}`}
            className="font-semibold text-brand underline-offset-2 hover:underline"
          >
            Confirmare de plată
          </Link>
        </p>
      ) : null}
      {share?.ok ? <RideShareLinks path={share.path} absoluteUrl={share.url} /> : null}
      {share && !share.ok ? (
        <p role="alert" className="mt-4 text-sm font-medium text-danger">
          {share.message}
        </p>
      ) : null}
      <Link
        href={result.returnHref}
        className="mt-6 inline-block text-sm font-semibold text-brand underline-offset-2 hover:underline"
      >
        {result.returnLabel}
      </Link>
    </article>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OcasiePayForm } from "@/components/ocazie-pay-form";
import { OcasieWatch } from "@/components/ocazie-watch";
import { getDeparture } from "@/lib/departures";
import { formatPeople } from "@/lib/format";
import { acceptedTripName, nearestLegLabel, OCASIE_STATUS_LABEL, pinSourceLabel } from "@/lib/ocazie";
import { readOcasie } from "@/lib/ocasii";
import { readPayments } from "@/lib/payments";
import { isStripeCheckoutEnabled } from "@/lib/stripe-mode";
import { paidRecordFor } from "@/lib/test-payment";

type OcasiePageProps = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ plata?: string | string[] }>;
};

export async function generateMetadata(props: OcasiePageProps): Promise<Metadata> {
  const { id } = await props.params;
  const request = await readOcasie(id);
  if (!request) {
    return { title: "Ocazie negăsită" };
  }
  return { title: "Ocazie" };
}

export default async function OcasiePage(props: OcasiePageProps) {
  const { id } = await props.params;
  const search = props.searchParams ? await props.searchParams : {};
  const paymentCancelled = search.plata === "anulata";
  const stripeEnabled = await isStripeCheckoutEnabled();
  const request = await readOcasie(id);
  if (!request) {
    notFound();
  }

  const trip = request.acceptedTripId ? await getDeparture(request.acceptedTripId) : undefined;
  const tripName = trip ? acceptedTripName(trip) : null;
  const leg = nearestLegLabel(request.latitude, request.longitude);
  const payments = request.status === "accepted" ? await readPayments() : [];
  const paid = paidRecordFor(payments, "ocazie", request.id);

  return (
    <article>
      <Link
        href="/"
        className="text-sm font-semibold text-brand underline-offset-2 hover:underline"
      >
        Înapoi la căutare
      </Link>
      <p className="mt-4 text-sm font-semibold tracking-wide text-brand uppercase">Ocazie</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">
        {OCASIE_STATUS_LABEL[request.status]}
      </h1>
      {request.status === "accepted" ? (
        <p className="mt-3 text-lg font-semibold break-words">
          {tripName ? `Cursa: ${tripName}` : "Cursa a fost acceptată."}
        </p>
      ) : (
        <p className="mt-3 text-sm leading-6 text-muted">
          Cererea este deschisă. Fără plată. O cursă în curs o poate accepta.
        </p>
      )}
      {request.status === "accepted" ? (
        <OcasiePayForm
          ocasieId={request.id}
          paidAmountRon={paid?.amountRon ?? null}
          paidFeeBani={paid?.feeBani ?? null}
          paidAt={paid?.paidAt ?? null}
          seats={request.headcount}
          stripeEnabled={stripeEnabled}
          paymentCancelled={paymentCancelled}
          receiptPath={paid ? `/confirmare/${paid.id}` : null}
        />
      ) : null}
      <dl className="mt-6 rounded-3xl border border-line bg-card p-4">
        <div>
          <dt className="text-sm font-semibold text-muted">Nume</dt>
          <dd className="mt-1 text-lg font-semibold break-words">{request.name}</dd>
        </div>
        <div className="mt-4">
          <dt className="text-sm font-semibold text-muted">Persoane</dt>
          <dd className="mt-1 tabular-nums">{formatPeople(request.headcount)}</dd>
        </div>
        <div className="mt-4">
          <dt className="text-sm font-semibold text-muted">Notă</dt>
          <dd className="mt-1 break-words">{request.note}</dd>
        </div>
        <div className="mt-4">
          <dt className="text-sm font-semibold text-muted">Pin</dt>
          <dd className="mt-1 break-words">
            {pinSourceLabel(request.pinSource)}
            {leg ? ` · ${leg}` : null}
          </dd>
        </div>
      </dl>
      <OcasieWatch active={request.status === "open"} />
    </article>
  );
}

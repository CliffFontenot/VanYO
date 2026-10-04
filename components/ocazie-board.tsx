"use client";

import { useActionState } from "react";
import { decideOcasie, type OcasieDecisionState } from "@/app/ocasie/actions";
import { CancelTestPaymentButton } from "@/components/cancel-test-payment";
import { TestPaymentLine } from "@/components/test-payment-line";
import { formatPeople } from "@/lib/format";
import type { ShownPaymentStatus } from "@/lib/test-payment";

export type OpenOcasieCard = {
  id: string;
  name: string;
  headcount: number;
  note: string;
  pinLabel: string;
  legLabel: string;
};

export type AcceptedOcasieCard = {
  id: string;
  name: string;
  headcount: number;
  statusLabel: ShownPaymentStatus;
  amountRon: number | null;
  paidAt: string | null;
  paymentId: string | null;
  stripeTestMode: boolean;
};

const initialState: OcasieDecisionState = { error: null };

export function OcasieBoard({
  tripId,
  openOcasii,
  acceptedOcasii,
}: {
  tripId: string;
  openOcasii: OpenOcasieCard[];
  acceptedOcasii: AcceptedOcasieCard[];
}) {
  return (
    <section className="mt-4 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Ocazii pe coridor</h2>
      <p className="mt-3 text-sm leading-6 text-muted">
        Cereri deschise, fără plată. Ignoră le ascunde doar pentru cursa asta.
      </p>
      {openOcasii.length === 0 ? (
        <p className="mt-4 text-sm font-semibold">Nicio ocazie deschisă pe coridor.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-4">
          {openOcasii.map((item) => (
            <li key={item.id}>
              <OcasieDecision tripId={tripId} item={item} />
            </li>
          ))}
        </ul>
      )}
      <AcceptedOcasiePayments tripId={tripId} items={acceptedOcasii} />
    </section>
  );
}

export function AcceptedOcasiePayments({
  tripId,
  items,
  framed = false,
}: {
  tripId: string;
  items: AcceptedOcasieCard[];
  framed?: boolean;
}) {
  if (items.length === 0) {
    return null;
  }

  const list = (
    <ul className="mt-3 flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id} className="min-w-0 text-sm break-words">
          <span className="font-semibold">{item.name}</span>
          <span className="text-muted"> · {formatPeople(item.headcount)}</span>
          <TestPaymentLine
            statusLabel={item.statusLabel}
            amountRon={item.amountRon}
            paidAt={item.paidAt}
            stripeTestMode={item.stripeTestMode}
          />
          {item.paymentId ? (
            <CancelTestPaymentButton tripId={tripId} paymentId={item.paymentId} />
          ) : null}
        </li>
      ))}
    </ul>
  );

  if (!framed) {
    return (
      <div className="mt-6 border-t border-line pt-4">
        <h3 className="text-sm font-semibold">Acceptate</h3>
        <p className="mt-2 text-sm leading-6 text-muted">
          TEST · fără încasare. Anulat readuce locurile.
        </p>
        {list}
      </div>
    );
  }

  return (
    <section className="mt-4 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Ocazii acceptate</h2>
      <p className="mt-3 text-sm leading-6 text-muted">
        TEST · fără încasare. Anulat readuce locurile.
      </p>
      {list}
    </section>
  );
}

function OcasieDecision({ tripId, item }: { tripId: string; item: OpenOcasieCard }) {
  const [state, formAction, pending] = useActionState(decideOcasie, initialState);

  return (
    <form action={formAction} className="min-w-0">
      <input type="hidden" name="tripId" value={tripId} />
      <input type="hidden" name="ocazieId" value={item.id} />
      <p className="font-semibold break-words">{item.name}</p>
      <p className="mt-1 text-sm tabular-nums text-muted">{formatPeople(item.headcount)}</p>
      <p className="mt-1 text-sm leading-6 break-words">{item.note}</p>
      <p className="mt-1 text-sm leading-6 text-muted break-words">
        {item.pinLabel}
        {item.legLabel ? ` · ${item.legLabel}` : null}
      </p>
      {state.error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="submit"
          name="intent"
          value="accept"
          disabled={pending}
          className="h-10 rounded-xl bg-brand px-3 text-sm font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
        >
          Acceptă
        </button>
        <button
          type="submit"
          name="intent"
          value="ignore"
          disabled={pending}
          className="h-10 rounded-xl border border-line bg-paper px-3 text-sm font-semibold text-brand disabled:opacity-60"
        >
          Ignoră
        </button>
      </div>
    </form>
  );
}

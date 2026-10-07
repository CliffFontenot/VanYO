"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { payOcasie, type OcasiePayState } from "@/app/ocasie/actions";
import { ChargeSummary } from "@/components/charge-summary";
import { TestBadge, TestModeBadge } from "@/components/test-badge";
import { formatBani, formatDateTimeRo } from "@/lib/format";
import { OCASIE_DEFAULT_RON, PAYMENT_RON_MAX, parsePaymentRon } from "@/lib/test-payment";

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";

export function OcasiePayForm({
  ocasieId,
  paidAmountRon,
  paidFeeBani = null,
  paidAt,
  seats,
  stripeEnabled,
  paymentCancelled,
  receiptPath = null,
}: {
  ocasieId: string;
  paidAmountRon: number | null;
  paidFeeBani?: number | null;
  paidAt: string | null;
  seats: number;
  stripeEnabled: boolean;
  paymentCancelled: boolean;
  receiptPath?: string | null;
}) {
  const initialState: OcasiePayState = {
    error: null,
    paid: paidAmountRon !== null && paidAt !== null,
    amountRon: paidAmountRon,
    feeBani: paidFeeBani,
    paidAt,
    receiptPath,
  };
  const [state, formAction, pending] = useActionState(payOcasie, initialState);
  const [fareText, setFareText] = useState(String(paidAmountRon ?? OCASIE_DEFAULT_RON));
  const fareRon = parsePaymentRon(fareText);
  const amount = state.amountRon;
  const when = state.paidAt;

  return (
    <form action={formAction} className="mt-4 rounded-3xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">
          {stripeEnabled ? "Plată" : "Plată test"}
        </h2>
        <TestBadge />
        {stripeEnabled ? <TestModeBadge /> : null}
      </div>
      <p className="mt-3 text-sm leading-6 text-muted">
        {stripeEnabled
          ? "Confirmă prețul în RON. Serverul trimite suma la Stripe Checkout, în TEST MODE."
          : "Confirmă prețul în RON. Butonul nu apelează o rețea de carduri și nu încasează bani."}
      </p>
      <input type="hidden" name="ocazieId" value={ocasieId} />
      <div className="mt-4">
        <label htmlFor="ocazie-pay-ron" className="text-sm font-semibold">
          Preț
        </label>
        <input
          id="ocazie-pay-ron"
          name="amountRon"
          type="number"
          inputMode="numeric"
          min={1}
          max={PAYMENT_RON_MAX}
          step={1}
          required
          value={fareText}
          onChange={(event) => setFareText(event.target.value)}
          disabled={pending || state.paid}
          className={fieldClassName}
        />
      </div>
      {fareRon !== null && !state.paid ? <ChargeSummary fareRon={fareRon} seats={seats} /> : null}
      {state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      {paymentCancelled && !state.paid ? (
        <p role="status" className="mt-3 text-sm font-medium text-ink">
          Ai anulat plata. Statusul rămâne Neachitat.
        </p>
      ) : null}
      {state.paid && amount !== null && when ? (
        <p role="status" className="mt-3 text-sm font-medium text-brand">
          Achitat (test) · {formatBani(amount * 100 + (state.feeBani ?? 0))} · {formatDateTimeRo(when)}
        </p>
      ) : null}
      {state.receiptPath ? (
        <p className="mt-3 text-sm">
          <Link href={state.receiptPath} className="font-semibold text-brand underline-offset-2 hover:underline">
            Confirmare de plată
          </Link>
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-4 h-12 w-full rounded-xl border border-accent bg-card text-base font-semibold text-brand-deep disabled:opacity-60"
      >
        {stripeEnabled ? "Plătește" : "Plătesc în app (test)"}
      </button>
    </form>
  );
}

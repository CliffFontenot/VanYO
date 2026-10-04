"use client";

import { useActionState, useState } from "react";
import { joinTrip, type JoinFormState } from "@/app/trips/actions";
import { RideShareLinks } from "@/components/ride-share-links";
import { TestBadge, TestModeBadge } from "@/components/test-badge";
import { formatDateTimeRo, formatRon } from "@/lib/format";

const initialState: JoinFormState = {
  error: null,
  saved: false,
  paid: false,
  amountRon: null,
  paidAt: null,
  sharePath: null,
  shareUrl: null,
  shareError: null,
};

type HeldShare = {
  path: string;
  url: string | null;
};

export function JoinTripForm({
  tripId,
  tripDate,
  priceRon,
  stops,
  stripeEnabled,
  paymentCancelled,
  referralCode = null,
}: {
  tripId: string;
  tripDate: string;
  priceRon: number;
  stops: { id: string; name: string }[];
  stripeEnabled: boolean;
  paymentCancelled: boolean;
  referralCode?: string | null;
}) {
  const [state, formAction, pending] = useActionState(joinTrip, initialState);
  const [held, setHeld] = useState<HeldShare | null>(null);
  if (state.sharePath && held?.path !== state.sharePath) {
    setHeld({ path: state.sharePath, url: state.shareUrl });
  }

  if (stops.length === 0) {
    return null;
  }

  return (
    <form suppressHydrationWarning action={formAction} className="mt-4 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display text-2xl leading-none text-pine-deep">Vin cu cursa asta</h2>
      <p className="mt-3 text-sm leading-6 text-muted">
        Numele și oprirea rămân pe lista acestei curse.
      </p>
      <input suppressHydrationWarning type="hidden" name="tripId" value={tripId} />
      <input suppressHydrationWarning type="hidden" name="date" value={tripDate} />
      {referralCode ? <input type="hidden" name="ref" value={referralCode} /> : null}
      <div className="mt-4">
        <label htmlFor="rider-name" className="text-sm font-semibold">
          Nume
        </label>
        <input suppressHydrationWarning
          id="rider-name"
          name="name"
          autoComplete="name"
          maxLength={60}
          required
          disabled={pending}
          className="mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink"
        />
      </div>
      <fieldset disabled={pending} className="mt-4">
        <legend className="text-sm font-semibold">Oprirea de urcare</legend>
        <div className="mt-2 grid gap-2">
          {stops.map((stop) => (
            <label
              key={stop.id}
              className="flex items-center gap-3 rounded-xl border border-line bg-paper px-3 py-3 text-base"
            >
              <input suppressHydrationWarning
                type="radio"
                name="stopId"
                value={stop.id}
                required
                className="size-4 accent-pine"
              />
              <span className="min-w-0 break-words">{stop.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      {state.saved && !state.paid ? (
        <p role="status" className="mt-3 text-sm font-medium text-pine">
          Ești pe listă.
        </p>
      ) : null}
      <button
        type="submit"
        name="intent"
        value="join"
        disabled={pending}
        className="mt-4 h-12 w-full rounded-xl bg-pine text-base font-semibold text-paper hover:bg-pine-deep disabled:opacity-60"
      >
        {pending ? "Se salvează…" : "Vin cu cursa asta"}
      </button>
      {state.shareError ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.shareError}
        </p>
      ) : null}
      {held ? <RideShareLinks path={held.path} absoluteUrl={held.url} /> : null}
      <div className="mt-4 border-t border-line pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-muted">Preț loc</p>
          <TestBadge />
          {stripeEnabled ? <TestModeBadge /> : null}
        </div>
        <p className="mt-1 font-display text-2xl tabular-nums text-pine-deep">{formatRon(priceRon)}</p>
        <p className="mt-2 text-sm leading-6 text-muted">
          {stripeEnabled
            ? "TEST MODE. Stripe Checkout de test, în RON. Suma o stabilește serverul."
            : "Butonul nu apelează o rețea de carduri și nu încasează bani."}
        </p>
        {paymentCancelled && !state.paid ? (
          <p role="status" className="mt-3 text-sm font-medium text-ink">
            Ai anulat plata. Statusul rămâne Neachitat.
          </p>
        ) : null}
        {state.paid && state.amountRon !== null && state.paidAt ? (
          <p role="status" className="mt-3 text-sm font-medium text-pine">
            Achitat (test) · {formatRon(state.amountRon)} · {formatDateTimeRo(state.paidAt)}
          </p>
        ) : null}
        <button
          type="submit"
          name="intent"
          value="pay"
          formNoValidate
          disabled={pending}
          className="mt-4 h-12 w-full rounded-xl border border-gold bg-card text-base font-semibold text-pine-deep disabled:opacity-60"
        >
          {stripeEnabled ? "Plătește" : "Plătesc în app (test)"}
        </button>
      </div>
    </form>
  );
}

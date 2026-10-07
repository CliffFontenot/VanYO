"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { joinTrip, type JoinFormState } from "@/app/trips/actions";
import { RideShareLinks } from "@/components/ride-share-links";
import { TestBadge, TestModeBadge } from "@/components/test-badge";
import { formatDateTimeRo, formatRon } from "@/lib/format";
import { useSegmentChoice } from "@/components/segment-choice";

const initialState: JoinFormState = {
  error: null,
  saved: false,
  paid: false,
  amountRon: null,
  paidAt: null,
  sharePath: null,
  shareUrl: null,
  shareError: null,
  receiptPath: null,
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
  initialName = "",
  seatCount = null,
}: {
  tripId: string;
  tripDate: string;
  priceRon: number;
  stops: { id: string; name: string }[];
  stripeEnabled: boolean;
  paymentCancelled: boolean;
  referralCode?: string | null;
  initialName?: string;
  seatCount?: number | null;
}) {
  const [state, formAction, pending] = useActionState(joinTrip, initialState);
  const [held, setHeld] = useState<HeldShare | null>(null);
  const choice = useSegmentChoice();
  if (state.sharePath && held?.path !== state.sharePath) {
    setHeld({ path: state.sharePath, url: state.shareUrl });
  }

  if (stops.length < 2) {
    return null;
  }

  const boardingStops = stops.slice(0, -1);
  const fromStopId = choice?.fromStopId && stops.some((stop) => stop.id === choice.fromStopId)
    ? choice.fromStopId
    : (boardingStops[0]?.id ?? "");
  const fromIndex = stops.findIndex((stop) => stop.id === fromStopId);
  const dropStops = stops.slice(fromIndex + 1);
  const toStopId = choice?.toStopId && dropStops.some((stop) => stop.id === choice.toStopId)
    ? choice.toStopId
    : (dropStops[dropStops.length - 1]?.id ?? "");
  const shownPrice = choice?.priceRon ?? priceRon;

  return (
    <form suppressHydrationWarning action={formAction} className="mt-4 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Vin cu cursa asta</h2>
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
          defaultValue={initialName}
          className="mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink"
        />
      </div>
      {seatCount ? (
        <p className="mt-4 text-sm font-semibold">
          Locuri: {seatCount}
          {seatCount > 1 ? (
            <span className="mt-1 block font-normal text-muted">
              Rezervarea din app este un loc pe nume.
            </span>
          ) : null}
        </p>
      ) : null}
      <fieldset disabled={pending} className="mt-4">
        <legend className="text-sm font-semibold">Oprirea de urcare</legend>
        <div className="mt-2 grid gap-2">
          {boardingStops.map((stop) => (
            <label
              key={stop.id}
              className="flex items-center gap-3 rounded-xl border border-line bg-paper px-3 py-3 text-base"
            >
              <input suppressHydrationWarning
                type="radio"
                name="stopId"
                value={stop.id}
                checked={stop.id === fromStopId}
                onChange={() => choice?.setFromStopId(stop.id)}
                required
                className="size-4 accent-brand"
              />
              <span className="min-w-0 break-words">{stop.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={pending} className="mt-4">
        <legend className="text-sm font-semibold">Cobor la</legend>
        <div className="mt-2 grid gap-2">
          {dropStops.map((stop) => (
            <label
              key={stop.id}
              className="flex items-center gap-3 rounded-xl border border-line bg-paper px-3 py-3 text-base"
            >
              <input suppressHydrationWarning
                type="radio"
                name="toStopId"
                value={stop.id}
                checked={stop.id === toStopId}
                onChange={() => choice?.setToStopId(stop.id)}
                required
                className="size-4 accent-brand"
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
        <p role="status" className="mt-3 text-sm font-medium text-brand">
          Ești pe listă.
        </p>
      ) : null}
      <button
        type="submit"
        name="intent"
        value="join"
        disabled={pending}
        className="mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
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
        <p className="mt-1 inline-flex rounded-full bg-accent px-3 py-1 font-display font-extrabold tracking-tight text-2xl tabular-nums text-ink">
          {formatRon(shownPrice)}
        </p>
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
          <p role="status" className="mt-3 text-sm font-medium text-brand">
            Achitat (test) · {formatRon(state.amountRon)} · {formatDateTimeRo(state.paidAt)}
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
          name="intent"
          value="pay"
          formNoValidate
          disabled={pending}
          className="mt-4 h-12 w-full rounded-xl border border-accent bg-card text-base font-semibold text-brand-deep disabled:opacity-60"
        >
          {stripeEnabled ? "Plătește" : "Plătesc în app (test)"}
        </button>
      </div>
    </form>
  );
}

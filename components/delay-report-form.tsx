"use client";

import { useActionState } from "react";
import { reportDelay, type ReportFormState } from "@/app/trips/actions";
import { DELAY_OPTIONS, RIDER_REPORT_NOTE } from "@/lib/trip-status";

const initialState: ReportFormState = { error: null, saved: false };

export function DelayReportForm({ tripId }: { tripId: string }) {
  const [state, formAction, pending] = useActionState(reportDelay, initialState);

  return (
    <form suppressHydrationWarning
      action={formAction}
      className="mt-4 rounded-3xl border border-line bg-card p-4"
    >
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">
        Raportează întârzierea
      </h2>
      <p className="mt-3 text-sm leading-6 text-muted">{RIDER_REPORT_NOTE}</p>
      <input suppressHydrationWarning type="hidden" name="tripId" value={tripId} />
      <fieldset className="mt-4 grid gap-2" disabled={pending}>
        <legend className="text-sm font-semibold">Varianta</legend>
        {DELAY_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="mt-2 flex items-center gap-3 rounded-xl border border-line bg-paper px-3 py-3 text-base"
          >
            <input suppressHydrationWarning
              type="radio"
              name="delay"
              value={option.value}
              required
              className="size-4 accent-brand"
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      {state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p role="status" className="mt-3 text-sm font-medium text-brand">
          Raportul a fost salvat.
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
      >
        {pending ? "Se salvează…" : "Raportează întârzierea"}
      </button>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { setTripLocation, type LocationFormState } from "@/app/admin/actions";

const initialState: LocationFormState = { error: null, saved: false };

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";

export function TripLocationForm({
  tripId,
  locationUrl,
}: {
  tripId: string;
  locationUrl: string | null;
}) {
  const [state, formAction, pending] = useActionState(setTripLocation, initialState);

  return (
    <form action={formAction} className="mt-4">
      <input type="hidden" name="tripId" value={tripId} />
      <label htmlFor={`location-${tripId}`} className="text-sm font-semibold">
        Locație live
      </label>
      <input
        id={`location-${tripId}`}
        name="locationUrl"
        type="url"
        inputMode="url"
        maxLength={2000}
        defaultValue={locationUrl ?? ""}
        placeholder="https://"
        className={fieldClassName}
      />
      <p className="mt-2 text-sm leading-6 text-muted">
        Opțional. Link Google Maps sau orice adresă https.
      </p>
      {state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      {state.saved && !state.error ? (
        <p role="status" className="mt-3 text-sm font-medium text-brand">
          Locația a fost salvată.
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-3 h-10 rounded-xl border border-line bg-paper px-3 text-sm font-semibold text-brand disabled:opacity-60"
      >
        {pending ? "Se salvează…" : "Salvează locația"}
      </button>
    </form>
  );
}

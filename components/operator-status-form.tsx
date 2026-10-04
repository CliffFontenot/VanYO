"use client";

import { useActionState } from "react";
import { setOperatorTripStatus, type StatusFormState } from "@/app/admin/actions";
import type { OperatorStatusCode, TripStatus } from "@/lib/trip-status";

const initialState: StatusFormState = { error: null };

const OPTIONS: readonly { code: OperatorStatusCode; label: string }[] = [
  { code: "on-time", label: "La timp" },
  { code: "delayed", label: "Întârziat" },
  { code: "cancelled", label: "Anulată" },
];

export function OperatorStatusForm({
  tripId,
  date,
  status,
}: {
  tripId: string;
  date: string;
  status: TripStatus;
}) {
  const [state, formAction, pending] = useActionState(setOperatorTripStatus, initialState);

  return (
    <form action={formAction} className="mt-4">
      <input type="hidden" name="tripId" value={tripId} />
      <input type="hidden" name="date" value={date} />
      <fieldset disabled={pending} className="grid gap-2">
        <legend className="text-sm font-semibold">Stare</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {OPTIONS.map((option) => {
            const active = status.operatorSet && status.code === option.code;
            return (
              <button
                key={option.code}
                type="submit"
                name="status"
                value={option.code}
                aria-pressed={active}
                className={
                  active
                    ? "h-10 rounded-xl bg-brand px-3 text-sm font-semibold text-white"
                    : "h-10 rounded-xl border border-line bg-paper px-3 text-sm font-semibold text-brand"
                }
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </fieldset>
      {state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

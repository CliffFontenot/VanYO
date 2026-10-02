"use client";

import { useActionState } from "react";
import { setTripRun, type RunFormState } from "@/app/drive/actions";
import { RUN_CODES, RUN_LABEL, type RunCode } from "@/lib/run";

const initialState: RunFormState = { error: null };

export function RunForm({
  tripId,
  runCode,
  onMarkInProgress,
}: {
  tripId: string;
  runCode: RunCode | null;
  onMarkInProgress: () => void;
}) {
  const [state, formAction, pending] = useActionState(setTripRun, initialState);

  return (
    <form action={formAction} className="mt-4">
      <input type="hidden" name="tripId" value={tripId} />
      <fieldset disabled={pending} className="grid gap-2">
        <legend className="text-sm font-semibold">Starea cursei</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {RUN_CODES.map((code) => {
            const active = runCode === code;
            return (
              <button
                key={code}
                type="submit"
                name="run"
                value={code}
                aria-pressed={active}
                onClick={() => {
                  if (code === "in-progress") {
                    onMarkInProgress();
                  }
                }}
                className={
                  active
                    ? "h-10 rounded-xl bg-pine px-3 text-sm font-semibold text-paper"
                    : "h-10 rounded-xl border border-line bg-paper px-3 text-sm font-semibold text-pine"
                }
              >
                {RUN_LABEL[code]}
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

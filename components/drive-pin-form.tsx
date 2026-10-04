"use client";

import { useActionState } from "react";
import { unlockDrivePin, type PinFormState } from "@/app/drive/pin-action";

const initialState: PinFormState = { error: null };

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";

export function DrivePinForm() {
  const [state, formAction, pending] = useActionState(unlockDrivePin, initialState);

  return (
    <form action={formAction} className="mt-4 rounded-3xl border border-line bg-card p-4" autoComplete="off">
      <label htmlFor="drive-pin" className="text-sm font-semibold">
        PIN
      </label>
      <input
        id="drive-pin"
        name="pin"
        type="password"
        inputMode="text"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={200}
        required
        className={fieldClassName}
      />
      <p className="mt-3 text-sm leading-6 text-muted">
        PIN-ul se verifică pe server. Browserul ține sesiunea 30 de zile.
      </p>
      {state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
      >
        {pending ? "Se verifică…" : "Deschide"}
      </button>
    </form>
  );
}

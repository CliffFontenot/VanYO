"use client";

import { useActionState, useEffect, useState } from "react";
import { createOcasie, type OcasieFormState } from "@/app/ocasie/actions";
import {
  OCASIE_HEADCOUNT_MAX,
  OCASIE_NAME_LIMIT,
  OCASIE_NOTE_LIMIT,
  corridorFallbackPin,
  isNearCorridor,
  pinSourceLabel,
  roundStoredPin,
} from "@/lib/ocazie";

const initialState: OcasieFormState = { error: null };

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";

type PinState =
  | { kind: "pending" }
  | { kind: "phone"; latitude: number; longitude: number }
  | { kind: "corridor"; latitude: number; longitude: number };

export function OcasieForm() {
  const [state, formAction, pending] = useActionState(createOcasie, initialState);
  const [pin, setPin] = useState<PinState>({ kind: "pending" });

  useEffect(() => {
    let cancelled = false;
    const fallback = corridorFallbackPin();

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const timer = window.setTimeout(() => {
        if (!cancelled) {
          setPin({ kind: "corridor", ...fallback });
        }
      }, 0);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (cancelled) {
          return;
        }
        const next = roundStoredPin(position.coords.latitude, position.coords.longitude);
        if (!next) {
          setPin({ kind: "corridor", ...fallback });
          return;
        }
        setPin({ kind: "phone", ...next });
      },
      () => {
        if (!cancelled) {
          setPin({ kind: "corridor", ...fallback });
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    );

    return () => {
      cancelled = true;
    };
  }, []);

  const ready = pin.kind !== "pending";
  const far = pin.kind === "phone" && !isNearCorridor(pin.latitude, pin.longitude);

  return (
    <form action={formAction} className="mt-6 rounded-3xl border border-line bg-card p-4">
      <p className="text-sm leading-6 text-muted">
        Fără plată. Cererea se salvează local, cu starea Deschisă.
      </p>
      <div className="mt-4">
        <label htmlFor="ocazie-name" className="text-sm font-semibold">
          Nume
        </label>
        <input
          id="ocazie-name"
          name="name"
          autoComplete="name"
          maxLength={OCASIE_NAME_LIMIT}
          required
          disabled={pending}
          className={fieldClassName}
        />
      </div>
      <div className="mt-4">
        <label htmlFor="ocazie-headcount" className="text-sm font-semibold">
          Persoane
        </label>
        <input
          id="ocazie-headcount"
          name="headcount"
          type="number"
          inputMode="numeric"
          min={1}
          max={OCASIE_HEADCOUNT_MAX}
          step={1}
          required
          defaultValue={1}
          disabled={pending}
          className={fieldClassName}
        />
      </div>
      <div className="mt-4">
        <label htmlFor="ocazie-note" className="text-sm font-semibold">
          Notă
        </label>
        <textarea
          id="ocazie-note"
          name="note"
          maxLength={OCASIE_NOTE_LIMIT}
          required
          rows={3}
          disabled={pending}
          placeholder="Unde să oprească șoferul"
          className="mt-1.5 w-full rounded-xl border border-line bg-paper px-3 py-3 text-base text-ink"
        />
      </div>
      <div className="mt-4">
        <p className="text-sm font-semibold">Pin</p>
        <p className="mt-1.5 text-sm leading-6 text-muted" role="status">
          {pin.kind === "pending" ? "Se citește locația telefonului…" : pinSourceLabel(pin.kind)}
        </p>
        {far ? (
          <p className="mt-2 text-sm leading-6 text-muted">
            Pinul este departe de coridor. O cursă în curs îl vede doar dacă e aproape.
          </p>
        ) : null}
      </div>
      {ready ? (
        <>
          <input type="hidden" name="pinSource" value={pin.kind} />
          <input type="hidden" name="latitude" value={pin.latitude} />
          <input type="hidden" name="longitude" value={pin.longitude} />
        </>
      ) : null}
      {state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending || !ready}
        className="mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
      >
        {pending ? "Se salvează…" : "Salvează ocazia"}
      </button>
    </form>
  );
}

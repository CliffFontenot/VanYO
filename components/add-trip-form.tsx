"use client";

import { useActionState, useState } from "react";
import { addDeparture, type DepartureFormState } from "@/app/admin/actions";
import { useOperatorName } from "@/components/operator-name";
import { OPERATOR_LABEL, STOPS, resolveStopId, type StopId } from "@/lib/trips";

const initialState: DepartureFormState = { error: null, saved: false };

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";

export function AddTripForm({ today }: { today: string }) {
  const unlockedName = useOperatorName();
  const [state, formAction, pending] = useActionState(addDeparture, initialState);
  const [operator, setOperator] = useState(unlockedName);
  const [from, setFrom] = useState<StopId>("bucharest-militari");
  const [to, setTo] = useState<StopId>("sinaia");
  const [date, setDate] = useState(today);
  const [localError, setLocalError] = useState<string | null>(null);

  return (
    <form
      action={formAction}
      autoComplete="off"
      className="rounded-3xl border border-line bg-card p-4"
      onSubmit={(event) => {
        if (from === to) {
          event.preventDefault();
          setLocalError("Alege opriri diferite.");
        }
      }}
    >
      <fieldset disabled={pending} className="grid gap-4">
        <div>
          <label htmlFor="departure-operator" className="text-sm font-semibold">
            Operator
          </label>
          <input
            id="departure-operator"
            name="operator"
            value={operator}
            maxLength={60}
            required
            onChange={(event) => setOperator(event.target.value)}
            className={fieldClassName}
          />
        </div>
        <div>
          <label htmlFor="departure-from" className="text-sm font-semibold">
            De unde
          </label>
          <select
            id="departure-from"
            name="from"
            value={from}
            onChange={(event) => {
              const stopId = resolveStopId(event.target.value);
              if (stopId) {
                setFrom(stopId);
              }
              setLocalError(null);
            }}
            className={fieldClassName}
          >
            {STOPS.map((stop) => (
              <option key={stop.id} value={stop.id}>
                {stop.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="departure-to" className="text-sm font-semibold">
            Până unde
          </label>
          <select
            id="departure-to"
            name="to"
            value={to}
            onChange={(event) => {
              const stopId = resolveStopId(event.target.value);
              if (stopId) {
                setTo(stopId);
              }
              setLocalError(null);
            }}
            className={fieldClassName}
          >
            {STOPS.map((stop) => (
              <option key={stop.id} value={stop.id}>
                {stop.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="departure-date" className="text-sm font-semibold">
            Data
          </label>
          <input
            id="departure-date"
            name="date"
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className={fieldClassName}
          />
        </div>
        <div>
          <label htmlFor="departure-depart" className="text-sm font-semibold">
            Plecare
          </label>
          <input
            id="departure-depart"
            name="departsAt"
            type="time"
            required
            className={fieldClassName}
          />
        </div>
        <div>
          <label htmlFor="departure-arrive" className="text-sm font-semibold">
            Sosire
          </label>
          <input
            id="departure-arrive"
            name="arrivesAt"
            type="time"
            required
            className={fieldClassName}
          />
        </div>
        <div>
          <label htmlFor="departure-price" className="text-sm font-semibold">
            Preț (RON)
          </label>
          <input
            id="departure-price"
            name="priceRon"
            type="number"
            inputMode="numeric"
            min={1}
            max={999}
            step={1}
            required
            className={fieldClassName}
          />
        </div>
        <div>
          <label htmlFor="departure-seats" className="text-sm font-semibold">
            Locuri
          </label>
          <input
            id="departure-seats"
            name="seatsLeft"
            type="number"
            inputMode="numeric"
            min={0}
            max={80}
            step={1}
            required
            className={fieldClassName}
          />
        </div>
        <div>
          <label htmlFor="departure-location" className="text-sm font-semibold">
            Locație live
          </label>
          <input
            id="departure-location"
            name="locationUrl"
            type="url"
            inputMode="url"
            maxLength={2000}
            placeholder="https://"
            className={fieldClassName}
          />
          <p className="mt-2 text-sm leading-6 text-muted">
            Opțional. Link Google Maps sau orice adresă https.
          </p>
        </div>
      </fieldset>
      {localError ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {localError}
        </p>
      ) : null}
      {state.error && !localError ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      {state.saved && !state.error && !localError ? (
        <p role="status" className="mt-3 text-sm font-medium text-pine">
          Cursa a fost adăugată.
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-4 h-12 w-full rounded-xl bg-pine text-base font-semibold text-paper hover:bg-pine-deep disabled:opacity-60"
      >
        {pending ? "Se salvează…" : "Adaugă cursa"}
      </button>
      <p className="mt-3 text-sm text-muted">
        Cursa salvată este marcată {OPERATOR_LABEL} și apare în căutare.
      </p>
    </form>
  );
}

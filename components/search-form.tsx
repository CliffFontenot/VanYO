"use client";

import Form from "next/form";
import { useState } from "react";
import { OPERATOR_LABEL, resolveStopId, SAMPLE_LABEL, STOPS, type StopId } from "@/lib/trips";

export type SearchDefaults = {
  from: string;
  to: string;
  date: string;
};

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";

export function SearchForm({ defaults }: { defaults: SearchDefaults }) {
  const initialFrom: StopId = resolveStopId(defaults.from) ?? "bucharest-militari";
  const requestedTo = resolveStopId(defaults.to);
  const initialTo: StopId =
    requestedTo && requestedTo !== initialFrom ? requestedTo : otherStop(initialFrom);

  const [from, setFrom] = useState<StopId>(initialFrom);
  const [to, setTo] = useState<StopId>(initialTo);
  const [date, setDate] = useState(defaults.date);
  const [error, setError] = useState<string | null>(null);

  function swapCities() {
    setFrom(to);
    setTo(from);
    setError(null);
  }

  return (
    <Form
      action="/trips"
      className="rounded-3xl border border-line bg-card p-4 shadow-[0_18px_40px_-28px_rgba(28,23,18,0.65)]"
      onSubmit={(event) => {
        if (from === to) {
          event.preventDefault();
          setError("Alege orașe diferite.");
        }
      }}
    >
      <div className="grid gap-4">
        <div>
          <label htmlFor="from" className="text-sm font-semibold">
            De unde
          </label>
          <select
            id="from"
            name="from"
            value={from}
            onChange={(event) => {
              const stopId = resolveStopId(event.target.value);
              if (stopId) {
                setFrom(stopId);
              }
              setError(null);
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

        <div className="flex justify-center">
          <button
            type="button"
            onClick={swapCities}
            className="inline-flex h-10 items-center rounded-full border border-line bg-paper px-4 text-sm font-semibold text-pine"
          >
            Inversează
          </button>
        </div>

        <div>
          <label htmlFor="to" className="text-sm font-semibold">
            Până unde
          </label>
          <select
            id="to"
            name="to"
            value={to}
            onChange={(event) => {
              const stopId = resolveStopId(event.target.value);
              if (stopId) {
                setTo(stopId);
              }
              setError(null);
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
          <label htmlFor="date" className="text-sm font-semibold">
            Data
          </label>
          <input
            id="date"
            name="date"
            type="date"
            required
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setError(null);
            }}
            className={fieldClassName}
          />
        </div>
      </div>

      {error ? (
        <p id="search-error" role="alert" className="mt-3 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        className="mt-4 h-12 w-full rounded-xl bg-pine text-base font-semibold text-paper hover:bg-pine-deep"
      >
        Caută curse
      </button>
      <p className="mt-3 text-sm text-muted">
        Cursele {SAMPLE_LABEL} sunt eșantion. Cursele {OPERATOR_LABEL} sunt adăugate de
        operator. Prețuri în RON.
      </p>
    </Form>
  );
}

function otherStop(stopId: StopId): StopId {
  return stopId === "sinaia" ? "bucharest-militari" : "sinaia";
}

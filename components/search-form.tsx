"use client";

import Form from "next/form";
import { useEffect, useState } from "react";
import { labelForChoice, PlaceField } from "@/components/place-field";
import { OPERATOR_LABEL, SAMPLE_LABEL } from "@/lib/trips";
import type { PickerChoice } from "@/lib/picker-choice";

export type SearchDefaults = {
  from: string;
  to: string;
  date: string;
  fromId?: string;
  toId?: string;
};

export function SearchForm({
  defaults,
  choices,
}: {
  defaults: SearchDefaults;
  choices: readonly PickerChoice[];
}) {
  const [from, setFrom] = useState(labelForChoice(defaults.from, choices) || "București");
  const [to, setTo] = useState(labelForChoice(defaults.to, choices) || "Sinaia");
  const [fromId, setFromId] = useState(defaults.fromId ?? "");
  const [toId, setToId] = useState(defaults.toId ?? "");
  const [date, setDate] = useState(defaults.date);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(timer);
  }, []);

  function swapCities() {
    setFrom(to);
    setTo(from);
    setFromId(toId);
    setToId(fromId);
    setError(null);
  }

  return (
    <Form
      action="/trips"
      className="rounded-3xl border border-line bg-card p-4 shadow-[0_18px_40px_-28px_rgba(30,20,51,0.65)]"
      onSubmit={(event) => {
        if (from.trim() !== "" && from.trim() === to.trim()) {
          event.preventDefault();
          setError("Alege orașe diferite.");
        }
      }}
    >
      <div className="grid gap-4">
        {ready ? <input type="hidden" name="fromId" value={fromId} /> : null}
        <PlaceField
          id="from"
          name="from"
          label="De unde"
          choices={choices}
          value={from}
          suggest
          required
          onChange={(value) => {
            setFrom(value);
            setFromId("");
            setError(null);
          }}
          onPick={(id) => setFromId(id ?? "")}
        />

        <div className="flex justify-center">
          <button
            type="button"
            onClick={swapCities}
            className="inline-flex h-10 items-center rounded-full border border-line bg-paper px-4 text-sm font-semibold text-brand"
          >
            Inversează
          </button>
        </div>

        {ready ? <input type="hidden" name="toId" value={toId} /> : null}
        <PlaceField
          id="to"
          name="to"
          label="Până unde"
          choices={choices}
          value={to}
          suggest
          required
          onChange={(value) => {
            setTo(value);
            setToId("");
            setError(null);
          }}
          onPick={(id) => setToId(id ?? "")}
        />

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
            className="mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink"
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
        className="search-submit mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep"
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

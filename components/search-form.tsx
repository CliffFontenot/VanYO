"use client";

import Form from "next/form";
import { useState } from "react";
import { labelForChoice, PlaceField } from "@/components/place-field";
import { OPERATOR_LABEL, SAMPLE_LABEL } from "@/lib/trips";
import type { PickerChoice } from "@/lib/picker-choice";

export type SearchDefaults = {
  from: string;
  to: string;
  date: string;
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
        if (from.trim() !== "" && from.trim() === to.trim()) {
          event.preventDefault();
          setError("Alege orașe diferite.");
        }
      }}
    >
      <div className="grid gap-4">
        <PlaceField
          id="from"
          name="from"
          label="De unde"
          choices={choices}
          value={from}
          required
          onChange={(value) => {
            setFrom(value);
            setError(null);
          }}
        />

        <div className="flex justify-center">
          <button
            type="button"
            onClick={swapCities}
            className="inline-flex h-10 items-center rounded-full border border-line bg-paper px-4 text-sm font-semibold text-pine"
          >
            Inversează
          </button>
        </div>

        <PlaceField
          id="to"
          name="to"
          label="Până unde"
          choices={choices}
          value={to}
          required
          onChange={(value) => {
            setTo(value);
            setError(null);
          }}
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

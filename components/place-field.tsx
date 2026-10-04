"use client";

import { useEffect, useMemo, useState } from "react";
import { normalizeStopName } from "@/lib/stop-name";
import type { PickerChoice } from "@/lib/picker-choice";

type LocalitySuggestion = {
  id: string;
  label: string;
};

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";

/** The label a choice submits. Unknown text stays as typed so the server can explain it. */
export function labelForChoice(raw: string, choices: readonly PickerChoice[]): string {
  const text = raw.trim();
  if (!text) {
    return "";
  }
  const folded = normalizeStopName(text);
  const match = choices.find(
    (choice) =>
      normalizeStopName(choice.label) === folded ||
      choice.tokens.some((token) => token === text || normalizeStopName(token) === folded),
  );
  return match?.label ?? text;
}

/**
 * A text field plus a datalist, so the form still submits with JavaScript off.
 * With JavaScript, a short list of buttons is easier to tap on a phone.
 */
export function PlaceField({
  id,
  name,
  label,
  choices,
  value,
  onChange,
  onPick,
  suggest = false,
  required = false,
  disabled = false,
}: {
  id: string;
  name?: string;
  label: string;
  choices: readonly PickerChoice[];
  value: string;
  onChange: (value: string) => void;
  /** Locality id when a village suggestion is chosen. Null for a place or a station. */
  onPick?: (localityId: string | null) => void;
  /** Ask /api/localitati. Driver city fields leave this off. */
  suggest?: boolean;
  required?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [localities, setLocalities] = useState<LocalitySuggestion[]>([]);
  const listId = `${id}-choices`;
  const matches = useMemo(() => filterChoices(choices, value), [choices, value]);
  const queryReady = suggest && normalizeStopName(value).length >= 2;
  const localityMatches = useMemo(
    () => (queryReady ? filterLocalities(localities, matches) : []),
    [localities, matches, queryReady],
  );

  useEffect(() => {
    if (!queryReady) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/localitati?q=${encodeURIComponent(value.trim())}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : { results: [] }))
        .then((body: unknown) => {
          setLocalities(readSuggestions(body));
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLocalities([]);
          }
        });
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [queryReady, value]);

  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        name={name}
        value={value}
        required={required}
        disabled={disabled}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        list={listId}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? `${id}-suggestions` : undefined}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 150);
        }}
        className={fieldClassName}
      />
      <datalist id={listId}>
        {choices.map((choice) => (
          <option key={choice.label} value={choice.label} />
        ))}
      </datalist>
      {open && matches.length > 0 ? (
        <ul id={`${id}-suggestions`} className="mt-2 flex flex-col gap-2">
          {matches.map((choice) => (
            <li key={choice.label}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(choice.label);
                  onPick?.(null);
                  setOpen(false);
                }}
                className="min-h-12 w-full rounded-xl border border-line bg-paper px-3 text-left text-base font-semibold text-ink"
              >
                {choice.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {open && localityMatches.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-2">
          {localityMatches.map((locality) => (
            <li key={locality.id}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(locality.label);
                  onPick?.(locality.id);
                  setOpen(false);
                }}
                className="min-h-12 w-full rounded-xl border border-line bg-paper px-3 text-left text-base font-semibold text-ink"
              >
                {locality.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function readSuggestions(body: unknown): LocalitySuggestion[] {
  if (!body || typeof body !== "object" || !("results" in body) || !Array.isArray(body.results)) {
    return [];
  }
  const out: LocalitySuggestion[] = [];
  for (const item of body.results) {
    if (!item || typeof item !== "object" || !("id" in item) || !("label" in item)) {
      continue;
    }
    const id = item.id;
    const label = item.label;
    if (typeof id !== "string" || typeof label !== "string" || !id.startsWith("loc-")) {
      continue;
    }
    out.push({ id, label });
    if (out.length >= 10) {
      break;
    }
  }
  return out;
}

function filterLocalities(localities: readonly LocalitySuggestion[], places: readonly PickerChoice[]): LocalitySuggestion[] {
  const taken = new Set(places.map((choice) => normalizeStopName(choice.label)));
  return localities.filter((locality) => !taken.has(normalizeStopName(locality.label))).slice(0, 8);
}

function filterChoices(choices: readonly PickerChoice[], value: string): PickerChoice[] {
  const folded = normalizeStopName(value);
  const pool = folded
    ? choices.filter(
        (choice) =>
          normalizeStopName(choice.label).includes(folded) ||
          choice.tokens.some((token) => normalizeStopName(token).includes(folded)),
      )
    : choices;
  return pool.slice(0, 8);
}

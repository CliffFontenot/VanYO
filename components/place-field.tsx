"use client";

import { useMemo, useState } from "react";
import { normalizeStopName } from "@/lib/stop-name";
import type { PickerChoice } from "@/lib/picker-choice";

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
  required = false,
  disabled = false,
}: {
  id: string;
  name?: string;
  label: string;
  choices: readonly PickerChoice[];
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const listId = `${id}-choices`;
  const matches = useMemo(() => filterChoices(choices, value), [choices, value]);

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
    </div>
  );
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

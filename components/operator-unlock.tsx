"use client";

import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { OperatorNameProvider } from "@/components/operator-name";

const STORAGE_KEY = "drum-bun-operator-name";
const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = () => listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function readStoredName(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY)?.trim().replace(/\s+/g, " ") ?? "";
  } catch {
    return "";
  }
}

function emptyName(): null {
  return null;
}

function publishName(name: string) {
  if (name) {
    window.localStorage.setItem(STORAGE_KEY, name);
  } else {
    window.localStorage.removeItem(STORAGE_KEY);
  }
  for (const listener of listeners) {
    listener();
  }
}

export function OperatorUnlock({ children }: { children: ReactNode }) {
  const storedName = useSyncExternalStore(subscribe, readStoredName, emptyName);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (storedName === null) {
    return <p className="mt-4 text-sm text-muted">Se încarcă…</p>;
  }

  if (!storedName) {
    return (
      <form
        className="mt-4 rounded-3xl border border-line bg-card p-4"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const next = draft.trim().replace(/\s+/g, " ");
          if (!next) {
            setError("Scrie numele.");
            return;
          }
          if (next.length > 60) {
            setError("Numele este prea lung.");
            return;
          }
          publishName(next);
          setError(null);
        }}
      >
        <label htmlFor="operator-gate-name" className="text-sm font-semibold">
          Nume
        </label>
        <input
          id="operator-gate-name"
          name="name"
          value={draft}
          autoComplete="name"
          maxLength={60}
          required
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          className={fieldClassName}
        />
        <p className="mt-3 text-sm leading-6 text-muted">
          Numele rămâne doar în acest browser. Nu există conturi.
        </p>
        {error ? (
          <p role="alert" className="mt-3 text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          className="mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep"
        >
          Continuă
        </button>
      </form>
    );
  }

  return (
    <OperatorNameProvider value={storedName}>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm font-semibold break-words">Nume: {storedName}</p>
        <button
          type="button"
          onClick={() => {
            publishName("");
            setDraft("");
          }}
          className="text-sm font-semibold text-brand underline-offset-2 hover:underline"
        >
          Schimbă numele
        </button>
      </div>
      {children}
    </OperatorNameProvider>
  );
}

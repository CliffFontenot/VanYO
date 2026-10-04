"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  confirmPhoneCode,
  forgetOnboardingPhone,
  requestPhoneCode,
  saveDriverDetails,
  saveDriverRoute,
} from "@/app/devino-sofer/actions";
import { DirectionEditor, directionPayload, emptyDirection, readDirection, reversedDirection, type EditorDirection } from "@/components/direction-editor";
import { OnboardingDone } from "@/components/onboarding-done";
import type { DirectionDraft } from "@/lib/onboarding";

const DRAFT_KEY = "drum-bun-onboarding-draft-v2";
const DRAFT_KEY_V1 = "drum-bun-onboarding-draft-v1";

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";
const primaryClassName =
  "mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep disabled:opacity-60";
const quietClassName =
  "mt-3 h-12 w-full rounded-xl border border-line bg-paper text-base font-semibold text-ink hover:bg-card disabled:opacity-60";

const STEPS = [
  { id: "phone", label: "Telefon" },
  { id: "code", label: "Cod" },
  { id: "profile", label: "Șofer" },
  { id: "outbound", label: "Dus" },
  { id: "return", label: "Întors" },
] as const;

type Step = (typeof STEPS)[number]["id"];

type StoredDraft = {
  step: Step;
  phone: string;
  name: string;
  plate: string;
  seats: string;
  outbound: EditorDirection;
  back: EditorDirection;
};

type DoneState = { name: string; driveHref: string | null };

function readStoredDraft(): StoredDraft | null {
  const current = readDraftKey(DRAFT_KEY);
  if (current) {
    return current;
  }
  return readDraftKey(DRAFT_KEY_V1);
}

function readDraftKey(key: string): StoredDraft | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    const draft = parsed as Partial<StoredDraft>;
    const outbound = readDirection(draft.outbound);
    const back = readDirection(draft.back);
    if (!outbound || !back || !isStep(draft.step)) {
      return null;
    }
    return {
      step: draft.step,
      phone: typeof draft.phone === "string" ? draft.phone : "",
      name: typeof draft.name === "string" ? draft.name : "",
      plate: typeof draft.plate === "string" ? draft.plate : "",
      seats: typeof draft.seats === "string" ? draft.seats : "8",
      outbound,
      back,
    };
  } catch {
    return null;
  }
}

function isStep(value: unknown): value is Step {
  return STEPS.some((step) => step.id === value);
}

export function OnboardingWizard({
  refCode,
  knownName,
  initialStep,
  phone: initialPhone,
}: {
  refCode: string;
  knownName: string;
  initialStep: "phone" | "profile" | "outbound";
  phone: string;
}) {
  const [step, setStep] = useState<Step>(initialStep);
  const [phone, setPhone] = useState(initialPhone);
  const [code, setCode] = useState("");
  const [name, setName] = useState(knownName);
  const [plate, setPlate] = useState("");
  const [seats, setSeats] = useState("8");
  const [outbound, setOutbound] = useState<EditorDirection>(emptyDirection);
  const [back, setBack] = useState<EditorDirection>(emptyDirection);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<DoneState | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Restore the sessionStorage draft once after hydration. The server render has no sessionStorage.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const stored = readStoredDraft();
    if (stored) {
      if (stored.name) {
        setName(stored.name);
      }
      if (stored.plate) {
        setPlate(stored.plate);
      }
      if (stored.seats) {
        setSeats(stored.seats);
      }
      setOutbound(stored.outbound);
      setBack(stored.back);
      if (initialStep === "phone" && stored.step === "code" && stored.phone) {
        setPhone(stored.phone);
        setStep("code");
      }
      if (initialStep === "outbound" && stored.step === "return") {
        setStep("return");
      }
    }
    setHydrated(true);
  }, [initialStep]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!hydrated || done) {
      return;
    }
    const draft: StoredDraft = { step, phone, name, plate, seats, outbound, back };
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [hydrated, done, step, phone, name, plate, seats, outbound, back]);

  function finish(nextName: string, driveHref: string | null) {
    sessionStorage.removeItem(DRAFT_KEY);
    setDone({ name: nextName || knownName, driveHref });
  }

  async function submitPhone(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNote(null);
    const result = await requestPhoneCode(phone);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCode("");
    setStep("code");
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNote(null);
    const result = await confirmPhoneCode(phone, code, refCode);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.name) {
      setName(result.name);
    }
    if (result.next === "done") {
      finish(result.name ?? name, result.driveHref);
      return;
    }
    setStep(result.next);
  }

  async function resendCode() {
    setPending(true);
    setError(null);
    setNote(null);
    const result = await requestPhoneCode(phone);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCode("");
    setNote("Poți scrie noul cod. E valabil 10 minute.");
  }

  async function submitProfile(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNote(null);
    const result = await saveDriverDetails({ name, plate, seats });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setStep("outbound");
  }

  async function changePhone() {
    setPending(true);
    setError(null);
    await forgetOnboardingPhone();
    setPending(false);
    setPhone("");
    setCode("");
    setStep("phone");
  }

  function continueOutbound(event: FormEvent) {
    event.preventDefault();
    const parsed = directionPayload(outbound);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    setNote(null);
    setStep("return");
  }

  function copyReturn() {
    setBack(reversedDirection(outbound));
    setError(null);
    setNote("Opririle sunt inversate. Alege ora de întoarcere. Poți modifica opririle.");
  }

  async function saveRoutes(returnRoute: EditorDirection | null) {
    const outboundParsed = directionPayload(outbound);
    if (!outboundParsed.ok) {
      setError(outboundParsed.error);
      setStep("outbound");
      return;
    }
    let returnParsed: DirectionDraft | null = null;
    if (returnRoute) {
      const parsed = directionPayload(returnRoute);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      returnParsed = parsed.value;
    }
    setPending(true);
    setError(null);
    setNote(null);
    const result = await saveDriverRoute({
      outbound: outboundParsed.value,
      returnRoute: returnParsed,
    });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    finish(name, result.driveHref);
  }

  if (done) {
    return <OnboardingDone name={done.name} driveHref={done.driveHref} />;
  }

  return (
    <div className="mt-6">
      <ol className="flex flex-wrap gap-2 text-xs font-semibold tracking-wide uppercase">
        {STEPS.map((item) => (
          <li key={item.id} className={item.id === step ? "text-brand" : "text-muted"} aria-current={item.id === step ? "step" : undefined}>
            {item.label}
          </li>
        ))}
      </ol>

      {step === "phone" ? (
        <form onSubmit={submitPhone} className="mt-4 rounded-3xl border border-line bg-card p-4">
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Telefon</h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Scrie numărul de telefon. Îl aducem la formatul +40.
          </p>
          <label htmlFor="onboarding-phone" className="mt-4 block text-sm font-semibold">
            Număr de telefon
          </label>
          <input
            id="onboarding-phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            disabled={pending}
            className={fieldClassName}
          />
          <Alert error={error} note={note} />
          <button type="submit" disabled={pending} className={primaryClassName}>
            {pending ? "Se trimite…" : "Continuă"}
          </button>
        </form>
      ) : null}

      {step === "code" ? (
        <form onSubmit={submitCode} className="mt-4 rounded-3xl border border-line bg-card p-4">
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Cod</h2>
          <p className="mt-3 text-sm leading-6 text-muted">Scrie codul de 6 cifre. E valabil 10 minute.</p>
          <label htmlFor="onboarding-code" className="mt-4 block text-sm font-semibold">
            Cod pentru {phone}
          </label>
          <input
            id="onboarding-code"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            disabled={pending}
            className={fieldClassName}
          />
          <Alert error={error} note={note} />
          <button type="submit" disabled={pending} className={primaryClassName}>
            {pending ? "Se verifică…" : "Confirmă"}
          </button>
          <button type="button" onClick={resendCode} disabled={pending} className={quietClassName}>
            Cere un cod nou
          </button>
          <button
            type="button"
            onClick={() => {
              setCode("");
              setError(null);
              setNote(null);
              setStep("phone");
            }}
            disabled={pending}
            className={quietClassName}
          >
            Alt număr
          </button>
        </form>
      ) : null}

      {step === "profile" ? (
        <form onSubmit={submitProfile} className="mt-4 rounded-3xl border border-line bg-card p-4">
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Șofer</h2>
          <p className="mt-3 text-sm leading-6 text-muted">Numele apare pe cursă după aprobare.</p>
          <label htmlFor="onboarding-name" className="mt-4 block text-sm font-semibold">
            Nume
          </label>
          <input
            id="onboarding-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            required
            disabled={pending}
            className={fieldClassName}
          />
          <label htmlFor="onboarding-plate" className="mt-4 block text-sm font-semibold">
            Număr de înmatriculare
          </label>
          <input
            id="onboarding-plate"
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="B 123 ABC"
            required
            disabled={pending}
            className={fieldClassName}
          />
          <label htmlFor="onboarding-seats" className="mt-4 block text-sm font-semibold">
            Locuri
          </label>
          <input
            id="onboarding-seats"
            value={seats}
            onChange={(event) => setSeats(event.target.value)}
            type="number"
            inputMode="numeric"
            min={1}
            max={80}
            step={1}
            required
            disabled={pending}
            className={fieldClassName}
          />
          <Alert error={error} note={note} />
          <button type="submit" disabled={pending} className={primaryClassName}>
            {pending ? "Se salvează…" : "Continuă"}
          </button>
          <button type="button" onClick={changePhone} disabled={pending} className={quietClassName}>
            Schimbă numărul
          </button>
        </form>
      ) : null}

      {step === "outbound" ? (
        <form onSubmit={continueOutbound} className="mt-4 rounded-3xl border border-line bg-card p-4">
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Dus</h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Poți adăuga mai multe plecări. Fiecare are zilele, ora, prețul în RON și opririle ei.
          </p>
          <DirectionEditor idPrefix="outbound" direction={outbound} onChange={setOutbound} pending={pending} />
          <Alert error={error} note={note} />
          <button type="submit" disabled={pending} className={primaryClassName}>
            Continuă la întoarcere
          </button>
          <button type="button" onClick={() => setStep("profile")} disabled={pending} className={quietClassName}>
            Înapoi
          </button>
        </form>
      ) : null}

      {step === "return" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void saveRoutes(back);
          }}
          className="mt-4 rounded-3xl border border-line bg-card p-4"
        >
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Întors</h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Poți copia dusul invers, îl poți modifica, sau poți sări peste întoarcere.
          </p>
          <button type="button" onClick={copyReturn} disabled={pending} className={quietClassName}>
            Aceeași rută invers
          </button>
          <DirectionEditor idPrefix="return" direction={back} onChange={setBack} pending={pending} />
          <Alert error={error} note={note} />
          <button type="submit" disabled={pending} className={primaryClassName}>
            {pending ? "Se salvează…" : "Salvează"}
          </button>
          <button type="button" onClick={() => void saveRoutes(null)} disabled={pending} className={quietClassName}>
            Nu mă întorc
          </button>
          <button type="button" onClick={() => setStep("outbound")} disabled={pending} className={quietClassName}>
            Înapoi
          </button>
        </form>
      ) : null}
    </div>
  );
}

function Alert({ error, note }: { error: string | null; note: string | null }) {
  if (error) {
    return (
      <p role="alert" className="mt-3 text-sm font-medium text-danger">
        {error}
      </p>
    );
  }
  if (note) {
    return <p className="mt-3 text-sm leading-6 text-brand">{note}</p>;
  }
  return null;
}

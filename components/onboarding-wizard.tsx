"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  confirmPhoneCode,
  forgetOnboardingPhone,
  previewCorridorStop,
  requestPhoneCode,
  saveDriverDetails,
  saveDriverRoute,
  searchCorridorStops,
} from "@/app/devino-sofer/actions";
import { OnboardingDone } from "@/components/onboarding-done";
import { StopPinMap } from "@/components/stop-pin-map";
import { WEEKDAYS, type RouteDraft } from "@/lib/onboarding";
import { distanceMeters, roundCoordinate } from "@/lib/phone-position";
import { SAME_STOP_METERS, normalizeStopName } from "@/lib/stop-name";

const DRAFT_KEY = "drum-bun-onboarding-draft-v1";
const MAX_STOPS = 8;
const DEFAULT_LATITUDE = 44.4345;
const DEFAULT_LONGITUDE = 26.0188;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";
const primaryClassName =
  "mt-4 h-12 w-full rounded-xl bg-pine text-base font-semibold text-paper hover:bg-pine-deep disabled:opacity-60";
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

type LocalStop = {
  key: string;
  id: string | null;
  name: string;
  latitude: number | null;
  longitude: number | null;
};

type LocalRoute = {
  stops: LocalStop[];
  weekdays: number[];
  departsAt: string;
  priceRon: string;
};

type StoredDraft = {
  step: Step;
  phone: string;
  name: string;
  plate: string;
  seats: string;
  outbound: LocalRoute;
  back: LocalRoute;
};

type DoneState = { name: string; driveHref: string | null };

function emptyRoute(): LocalRoute {
  return { stops: [], weekdays: [], departsAt: "", priceRon: "" };
}

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `stop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function readStoredDraft(): StoredDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    const draft = parsed as Partial<StoredDraft>;
    const outbound = readRoute(draft.outbound);
    const back = readRoute(draft.back);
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

function readRoute(value: unknown): LocalRoute | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const route = value as Partial<LocalRoute>;
  if (!Array.isArray(route.stops) || !Array.isArray(route.weekdays)) {
    return null;
  }
  const stops = route.stops.map(readStop).filter((stop): stop is LocalStop => stop !== null);
  const weekdays = route.weekdays.filter(
    (day): day is number => typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 7,
  );
  return {
    stops: stops.slice(0, MAX_STOPS),
    weekdays: [...new Set(weekdays)],
    departsAt: typeof route.departsAt === "string" ? route.departsAt.slice(0, 5) : "",
    priceRon: typeof route.priceRon === "string" ? route.priceRon : "",
  };
}

function readStop(value: unknown): LocalStop | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const stop = value as Partial<LocalStop>;
  if (typeof stop.name !== "string" || stop.name.trim().length < 2) {
    return null;
  }
  return {
    key: typeof stop.key === "string" ? stop.key : newKey(),
    id: typeof stop.id === "string" ? stop.id : null,
    name: stop.name,
    latitude: typeof stop.latitude === "number" ? stop.latitude : null,
    longitude: typeof stop.longitude === "number" ? stop.longitude : null,
  };
}

function toPayload(route: LocalRoute): { ok: true; value: RouteDraft } | { ok: false; error: string } {
  if (route.stops.length < 2) {
    return { ok: false, error: "Adaugă cel puțin două opriri, în ordine." };
  }
  if (route.weekdays.length < 1) {
    return { ok: false, error: "Alege cel puțin o zi." };
  }
  if (!TIME_PATTERN.test(route.departsAt)) {
    return { ok: false, error: "Ora de plecare nu este validă." };
  }
  const priceRon = Number(route.priceRon.trim());
  if (!Number.isInteger(priceRon) || priceRon < 1 || priceRon > 999) {
    return { ok: false, error: "Prețul trebuie să fie un număr întreg de RON." };
  }
  const seen = new Set<string>();
  const stops: RouteDraft["stops"] = [];
  for (const stop of route.stops) {
    if (stop.id) {
      if (seen.has(stop.id)) {
        return { ok: false, error: "Oprirea apare de două ori pe rută." };
      }
      seen.add(stop.id);
      stops.push({ kind: "existing", id: stop.id });
      continue;
    }
    if (stop.latitude === null || stop.longitude === null) {
      return { ok: false, error: "Alege locul opririi pe hartă." };
    }
    stops.push({
      kind: "new",
      name: stop.name,
      latitude: stop.latitude,
      longitude: stop.longitude,
    });
  }
  return {
    ok: true,
    value: { stops, weekdays: route.weekdays, departsAt: route.departsAt, priceRon },
  };
}

function matchingStop(
  stops: readonly LocalStop[],
  candidate: { id: string | null; name: string; latitude: number | null; longitude: number | null },
): LocalStop | null {
  const nameKey = normalizeStopName(candidate.name);
  for (const stop of stops) {
    if (candidate.id && stop.id === candidate.id) {
      return stop;
    }
    if (nameKey && normalizeStopName(stop.name) === nameKey) {
      return stop;
    }
    if (
      candidate.latitude !== null &&
      candidate.longitude !== null &&
      stop.latitude !== null &&
      stop.longitude !== null &&
      distanceMeters(
        { latitude: candidate.latitude, longitude: candidate.longitude },
        { latitude: stop.latitude, longitude: stop.longitude },
      ) <= SAME_STOP_METERS
    ) {
      return stop;
    }
  }
  return null;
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
  const [outbound, setOutbound] = useState<LocalRoute>(emptyRoute);
  const [back, setBack] = useState<LocalRoute>(emptyRoute);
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
    const parsed = toPayload(outbound);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    setNote(null);
    setStep("return");
  }

  function copyReturn() {
    setBack({
      stops: [...outbound.stops].reverse().map((stop) => ({ ...stop, key: newKey() })),
      weekdays: [...outbound.weekdays],
      departsAt: "",
      priceRon: outbound.priceRon,
    });
    setError(null);
    setNote("Opririle sunt inversate. Alege ora de întoarcere.");
  }

  async function saveRoutes(returnRoute: LocalRoute | null) {
    const outboundParsed = toPayload(outbound);
    if (!outboundParsed.ok) {
      setError(outboundParsed.error);
      setStep("outbound");
      return;
    }
    let returnParsed: RouteDraft | null = null;
    if (returnRoute) {
      const parsed = toPayload(returnRoute);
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
          <li key={item.id} className={item.id === step ? "text-pine" : "text-muted"} aria-current={item.id === step ? "step" : undefined}>
            {item.label}
          </li>
        ))}
      </ol>

      {step === "phone" ? (
        <form onSubmit={submitPhone} className="mt-4 rounded-3xl border border-line bg-card p-4">
          <h2 className="font-display text-2xl leading-none text-pine-deep">Telefon</h2>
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
          <h2 className="font-display text-2xl leading-none text-pine-deep">Cod</h2>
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
          <h2 className="font-display text-2xl leading-none text-pine-deep">Șofer</h2>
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
          <h2 className="font-display text-2xl leading-none text-pine-deep">Dus</h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Adaugă opririle în ordinea plecării. O zi, o oră, un preț în RON pentru toată cursa.
          </p>
          <RouteEditor idPrefix="outbound" route={outbound} onChange={setOutbound} pending={pending} />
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
          <h2 className="font-display text-2xl leading-none text-pine-deep">Întors</h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Poți copia dusul invers, îl poți modifica, sau poți sări peste întoarcere.
          </p>
          <button type="button" onClick={copyReturn} disabled={pending} className={quietClassName}>
            Aceeași rută invers
          </button>
          <RouteEditor idPrefix="return" route={back} onChange={setBack} pending={pending} />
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
    return <p className="mt-3 text-sm leading-6 text-pine">{note}</p>;
  }
  return null;
}

function RouteEditor({
  idPrefix,
  route,
  onChange,
  pending,
}: {
  idPrefix: string;
  route: LocalRoute;
  onChange: (route: LocalRoute) => void;
  pending: boolean;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string }[]>([]);
  const [newName, setNewName] = useState("");
  const [pin, setPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [placed, setPlaced] = useState(false);
  const [locating, setLocating] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNote, setLocalNote] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 1) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchCorridorStops(text).then((rows) => {
        if (!cancelled) {
          setHits(rows);
        }
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  function addStop(stop: LocalStop, successNote: string | null) {
    if (route.stops.length >= MAX_STOPS) {
      setLocalError("Poți adăuga cel mult 8 opriri.");
      setLocalNote(null);
      return;
    }
    if (matchingStop(route.stops, stop)) {
      setLocalError(`Oprirea este deja în rută: ${stop.name}.`);
      setLocalNote(null);
      return;
    }
    onChange({ ...route, stops: [...route.stops, stop] });
    setLocalError(null);
    setLocalNote(successNote);
    setQuery("");
    setHits([]);
    setNewName("");
    setPlaced(false);
  }

  function addExisting(hit: { id: string; name: string }) {
    addStop(
      { key: newKey(), id: hit.id, name: hit.name, latitude: null, longitude: null },
      null,
    );
  }

  async function addNewStop() {
    if (!placed || !pin) {
      setLocalError("Alege locul cu harta sau cu locația ta.");
      setLocalNote(null);
      return;
    }
    setLocalError(null);
    setLocalNote(null);
    const result = await previewCorridorStop({
      name: newName,
      latitude: pin.latitude,
      longitude: pin.longitude,
    });
    if (!alive.current) {
      return;
    }
    if (!result.ok) {
      setLocalError(result.error);
      return;
    }
    if (result.stop.kind === "existing") {
      addStop(
        {
          key: newKey(),
          id: result.stop.id,
          name: result.stop.name,
          latitude: pin.latitude,
          longitude: pin.longitude,
        },
        `Folosim oprirea existentă: ${result.stop.name}.`,
      );
      return;
    }
    addStop(
      {
        key: newKey(),
        id: null,
        name: result.stop.name,
        latitude: result.stop.latitude,
        longitude: result.stop.longitude,
      },
      null,
    );
  }

  function useMyLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocalError("Browserul nu poate citi locația. Pune pinul pe hartă.");
      return;
    }
    setLocating(true);
    setLocalError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!alive.current) {
          return;
        }
        setPin({
          latitude: roundCoordinate(position.coords.latitude),
          longitude: roundCoordinate(position.coords.longitude),
        });
        setPlaced(true);
        setLocating(false);
      },
      () => {
        if (!alive.current) {
          return;
        }
        setLocating(false);
        setLocalError("Nu am putut citi locația. Pune pinul pe hartă.");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 },
    );
  }

  function moveStop(index: number, direction: -1 | 1) {
    const next = index + direction;
    if (next < 0 || next >= route.stops.length) {
      return;
    }
    const stops = [...route.stops];
    const [item] = stops.splice(index, 1);
    if (!item) {
      return;
    }
    stops.splice(next, 0, item);
    onChange({ ...route, stops });
  }

  const shownHits = query.trim().length < 1 ? [] : hits;

  return (
    <div className="mt-4">
      <label htmlFor={`${idPrefix}-search`} className="text-sm font-semibold">
        Caută oprirea
      </label>
      <input
        id={`${idPrefix}-search`}
        value={query}
        onChange={(event) => {
          const next = event.target.value;
          setQuery(next);
          if (next.trim().length < 1) {
            setHits([]);
          }
        }}
        disabled={pending}
        className={fieldClassName}
      />
      {shownHits.length > 0 ? (
        <ul className="mt-2 overflow-hidden rounded-xl border border-line">
          {shownHits.map((hit) => (
            <li key={hit.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => addExisting(hit)}
                disabled={pending}
                className="w-full px-3 py-3 text-left text-sm hover:bg-paper disabled:opacity-60"
              >
                {hit.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <ol className="mt-4 space-y-2">
        {route.stops.map((stop, index) => (
          <li key={stop.key} className="rounded-xl border border-line bg-paper px-3 py-3">
            <p className="text-sm font-semibold">
              {index + 1}. {stop.name}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => moveStop(index, -1)}
                disabled={pending || index === 0}
                className="h-10 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-60"
              >
                Sus
              </button>
              <button
                type="button"
                onClick={() => moveStop(index, 1)}
                disabled={pending || index === route.stops.length - 1}
                className="h-10 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-60"
              >
                Jos
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...route, stops: route.stops.filter((item) => item.key !== stop.key) })}
                disabled={pending}
                className="h-10 rounded-xl border border-line px-3 text-sm font-semibold text-danger disabled:opacity-60"
              >
                Șterge
              </button>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-4">
        <label htmlFor={`${idPrefix}-new-name`} className="text-sm font-semibold">
          Oprire nouă
        </label>
        <input
          id={`${idPrefix}-new-name`}
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          disabled={pending}
          className={fieldClassName}
        />
        <p className="mt-2 text-sm leading-6 text-muted">
          Alege locul cu harta sau cu locația ta. Nu scrie coordonate.
        </p>
        <StopPinMap
          latitude={pin?.latitude ?? DEFAULT_LATITUDE}
          longitude={pin?.longitude ?? DEFAULT_LONGITUDE}
          onPick={(latitude, longitude) => {
            setPin({ latitude, longitude });
            setPlaced(true);
            setLocalError(null);
          }}
        />
        <p className="mt-2 text-sm text-muted">{placed ? "Pin pus pe hartă." : "Pinul nu e pus. Apasă pe hartă."}</p>
        <button type="button" onClick={useMyLocation} disabled={pending || locating} className={quietClassName}>
          {locating ? "Se citește locația…" : "Folosește locația mea"}
        </button>
        <button type="button" onClick={() => void addNewStop()} disabled={pending || !placed} className={primaryClassName}>
          Adaugă oprirea
        </button>
      </div>

      <Alert error={localError} note={localNote} />

      <fieldset className="mt-4" disabled={pending}>
        <legend className="text-sm font-semibold">Zile</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {WEEKDAYS.map((day) => {
            const selected = route.weekdays.includes(day.id);
            return (
              <button
                key={day.id}
                type="button"
                aria-pressed={selected}
                aria-label={day.label}
                onClick={() => {
                  const weekdays = selected
                    ? route.weekdays.filter((item) => item !== day.id)
                    : [...route.weekdays, day.id].sort((left, right) => left - right);
                  onChange({ ...route, weekdays });
                }}
                className={
                  selected
                    ? "h-10 rounded-xl bg-pine px-3 text-sm font-semibold text-paper"
                    : "h-10 rounded-xl border border-line bg-paper px-3 text-sm font-semibold"
                }
              >
                {day.short}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label htmlFor={`${idPrefix}-time`} className="mt-4 block text-sm font-semibold">
        Ora de plecare
      </label>
      <input
        id={`${idPrefix}-time`}
        type="time"
        value={route.departsAt}
        onChange={(event) => onChange({ ...route, departsAt: event.target.value.slice(0, 5) })}
        disabled={pending}
        className={fieldClassName}
      />
      <label htmlFor={`${idPrefix}-price`} className="mt-4 block text-sm font-semibold">
        Preț pentru toată cursa, în RON
      </label>
      <input
        id={`${idPrefix}-price`}
        value={route.priceRon}
        onChange={(event) => onChange({ ...route, priceRon: event.target.value })}
        inputMode="numeric"
        disabled={pending}
        className={fieldClassName}
      />
    </div>
  );
}

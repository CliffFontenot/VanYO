import { addDays, isoWeekday } from "@/lib/format";
import { isLatitude, isLongitude } from "@/lib/phone-position";
import { FARE_RANGE_ERROR } from "@/lib/segment-fare-math";
import { cleanPickupName, cleanStopName } from "@/lib/stop-name";

export const WEEKDAYS = [
  { id: 1, short: "Lu", label: "Luni" },
  { id: 2, short: "Ma", label: "Marți" },
  { id: 3, short: "Mi", label: "Miercuri" },
  { id: 4, short: "Jo", label: "Joi" },
  { id: 5, short: "Vi", label: "Vineri" },
  { id: 6, short: "Sâ", label: "Sâmbătă" },
  { id: 7, short: "Du", label: "Duminică" },
] as const;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const STOP_ID_PATTERN = /^[a-z0-9-]{1,80}$/;

/** Driver trips are generated this many days ahead. SAMPLE trips stay on their own window. */
export const OPERATOR_WINDOW_DAYS = 21;
export const MAX_STOPS = 16;
export const MAX_DEPARTURES = 6;

export const PHONE_ERROR = "Scrie un număr de telefon din România.";
export const PHONE_LIMIT_ERROR = "Poți cere cel mult 3 coduri în 15 minute pentru acest număr.";
export const IP_LIMIT_ERROR = "Prea multe cereri de pe rețeaua asta. Încearcă peste o oră.";
export const CODE_SHAPE_ERROR = "Scrie codul de 6 cifre.";
export const CODE_WRONG_ERROR = "Cod greșit.";
export const CODE_EXPIRED_ERROR = "Codul a expirat. Cere unul nou.";
export const CODE_ATTEMPTS_ERROR = "Prea multe încercări. Cere un cod nou.";
export const CODE_USED_ERROR = "Codul a fost deja folosit. Cere unul nou.";
export const OUTSIDE_CORRIDOR_ERROR = "Alege un loc din România.";

export type ExistingStopDraft = { kind: "existing"; id: string };
export type NewStopDraft = {
  kind: "new";
  name: string;
  latitude: number;
  longitude: number;
  /** Set when the driver dropped a pin with "Adaugă punct de îmbarcare". */
  pickup?: boolean;
};
export type StopDraft = ExistingStopDraft | NewStopDraft;

export type FareOverrideDraft = {
  fromIndex: number;
  toIndex: number;
  priceRon: number;
};

export type RouteDraft = {
  stops: StopDraft[];
  weekdays: number[];
  departsAt: string;
  priceRon: number;
  fareOverrides: FareOverrideDraft[];
};

/** One direction (dus or întors) can hold several departures. */
export type DirectionDraft = {
  departures: RouteDraft[];
};

export function cleanDriverName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) {
    return null;
  }
  return name;
}

/** Romanian plate, stored as `B 123 ABC`. */
export function cleanPlate(value: string): string | null {
  const compact = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const match = /^([A-Z]{1,2})(\d{2,3})([A-Z]{3})$/.exec(compact);
  if (!match) {
    return null;
  }
  return `${match[1]} ${match[2]} ${match[3]}`;
}

export function cleanSeats(value: unknown): number | null {
  const seats = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isInteger(seats) || seats < 1 || seats > 80) {
    return null;
  }
  return seats;
}

export function formatWeekdays(days: readonly number[]): string {
  return days
    .slice()
    .sort((left, right) => left - right)
    .map((day) => WEEKDAYS.find((item) => item.id === day)?.label ?? "")
    .filter(Boolean)
    .join(", ");
}

/** One date per chosen weekday inside the operator horizon (21 days from today). */
export function datesForWeekdays(weekdays: readonly number[], today: string): string[] {
  const wanted = new Set(weekdays);
  const dates: string[] = [];
  for (let offset = 0; offset < OPERATOR_WINDOW_DAYS; offset += 1) {
    const date = addDays(today, offset);
    if (wanted.has(isoWeekday(date))) {
      dates.push(date);
    }
  }
  return dates;
}

export function parseRouteDraft(value: unknown): { ok: true; route: RouteDraft } | { ok: false; error: string } {
  if (!isRecord(value)) {
    return { ok: false, error: "Ruta nu este validă." };
  }
  const stops = parseStopDrafts(value.stops);
  if (!stops) {
    return { ok: false, error: "Adaugă cel puțin două opriri, în ordine." };
  }
  const weekdays = parseWeekdays(value.weekdays);
  if (!weekdays) {
    return { ok: false, error: "Alege cel puțin o zi." };
  }
  const departsAt = typeof value.departsAt === "string" ? value.departsAt.trim() : "";
  if (!TIME_PATTERN.test(departsAt)) {
    return { ok: false, error: "Ora de plecare nu este validă." };
  }
  const priceRon = value.priceRon;
  if (typeof priceRon !== "number" || !Number.isInteger(priceRon) || priceRon < 1 || priceRon > 999) {
    return { ok: false, error: "Prețul trebuie să fie un număr întreg de RON." };
  }
  const fareOverrides = parseFareOverrides(value.fareOverrides, stops.length, priceRon);
  if (!fareOverrides) {
    return { ok: false, error: FARE_RANGE_ERROR };
  }
  return { ok: true, route: { stops, weekdays, departsAt, priceRon, fareOverrides } };
}

export function parseDirectionDraft(
  value: unknown,
): { ok: true; direction: DirectionDraft } | { ok: false; error: string } {
  if (!isRecord(value) || !Array.isArray(value.departures)) {
    return { ok: false, error: "Adaugă cel puțin o plecare." };
  }
  if (value.departures.length < 1 || value.departures.length > MAX_DEPARTURES) {
    return { ok: false, error: "Adaugă cel puțin o plecare." };
  }
  const departures: RouteDraft[] = [];
  for (const item of value.departures) {
    const parsed = parseRouteDraft(item);
    if (!parsed.ok) {
      return parsed;
    }
    departures.push(parsed.route);
  }
  return { ok: true, direction: { departures } };
}

export function parseOptionalDirection(
  value: unknown,
): { ok: true; direction: DirectionDraft | null } | { ok: false; error: string } {
  if (value === null) {
    return { ok: true, direction: null };
  }
  return parseDirectionDraft(value);
}

function parseFareOverrides(value: unknown, stopCount: number, fullPriceRon: number): FareOverrideDraft[] | null {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const last = stopCount - 1;
  const overrides: FareOverrideDraft[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const fromIndex = item.fromIndex;
    const toIndex = item.toIndex;
    const priceRon = item.priceRon;
    if (
      typeof fromIndex !== "number" ||
      typeof toIndex !== "number" ||
      typeof priceRon !== "number" ||
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      !Number.isInteger(priceRon)
    ) {
      return null;
    }
    if (fromIndex < 0 || toIndex <= fromIndex || toIndex > last) {
      return null;
    }
    if (fromIndex === 0 && toIndex === last) {
      continue;
    }
    if (priceRon < 1 || priceRon > fullPriceRon) {
      return null;
    }
    overrides.push({ fromIndex, toIndex, priceRon });
  }
  return overrides;
}

function parseWeekdays(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 7) {
    return null;
  }
  const days: number[] = [];
  for (const item of value) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 1 || item > 7 || days.includes(item)) {
      return null;
    }
    days.push(item);
  }
  return days;
}

function parseStopDrafts(value: unknown): StopDraft[] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_STOPS) {
    return null;
  }
  const stops: StopDraft[] = [];
  for (const item of value) {
    const stop = parseStopDraft(item);
    if (!stop) {
      return null;
    }
    stops.push(stop);
  }
  return stops;
}

function parseStopDraft(value: unknown): StopDraft | null {
  if (!isRecord(value)) {
    return null;
  }
  if (value.kind === "existing") {
    if (typeof value.id !== "string" || !STOP_ID_PATTERN.test(value.id)) {
      return null;
    }
    return { kind: "existing", id: value.id };
  }
  if (value.kind !== "new") {
    return null;
  }
  if (value.pickup === true) {
    const name = typeof value.name === "string" ? cleanPickupName(value.name) : null;
    if (!name || !isLatitude(value.latitude) || !isLongitude(value.longitude)) {
      return null;
    }
    return { kind: "new", name, latitude: value.latitude, longitude: value.longitude, pickup: true };
  }
  const name = typeof value.name === "string" ? cleanStopName(value.name) : null;
  if (!name || !isLatitude(value.latitude) || !isLongitude(value.longitude)) {
    return null;
  }
  return { kind: "new", name, latitude: value.latitude, longitude: value.longitude };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

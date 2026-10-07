const BUCHAREST_TIME_ZONE = "Europe/Bucharest";

export function todayInBucharest(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUCHAREST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** HH:MM in Europe/Bucharest. */
export function clockInBucharest(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BUCHAREST_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

/** Monday is 1 and Sunday is 7, for the civil ISO date. */
export function isoWeekday(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  const js = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return js === 0 ? 7 : js;
}

/** Arrival on the same civil day, or null when it would pass midnight. */
export function clockAfter(depart: string, minutes: number): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(depart);
  if (!match || !Number.isInteger(minutes) || minutes < 1) {
    return null;
  }
  const total = Number(match[1]) * 60 + Number(match[2]) + minutes;
  if (total >= 24 * 60) {
    return null;
  }
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function formatDateTimeRo(isoInstant: string): string {
  const date = new Date(isoInstant);
  if (Number.isNaN(date.getTime())) {
    return isoInstant;
  }
  return new Intl.DateTimeFormat("ro-RO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: BUCHAREST_TIME_ZONE,
  }).format(date);
}

/** Clock with seconds, for the last GPS send on the drive page. */
export function formatClockRo(isoInstant: string): string {
  const date = new Date(isoInstant);
  if (Number.isNaN(date.getTime())) {
    return isoInstant;
  }
  const parts = new Intl.DateTimeFormat("ro-RO", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: BUCHAREST_TIME_ZONE,
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("hour")}:${pick("minute")}:${pick("second")}`;
}

export function formatDateRo(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("ro-RO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Trip calendar date spoken in Europe/Bucharest. Noon UTC stays on that civil day. */
export function formatBucharestDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat("ro-RO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: BUCHAREST_TIME_ZONE,
  }).format(date);
}

export function formatRon(amount: number): string {
  const formatted = new Intl.NumberFormat("ro-RO", {
    maximumFractionDigits: 0,
  }).format(amount);
  return `${formatted} RON`;
}

/** Whole lei, or lei with bani, from an integer number of bani. */
export function formatBani(bani: number): string {
  const negative = bani < 0;
  const abs = Math.abs(Math.round(bani));
  const lei = Math.floor(abs / 100);
  const rest = abs % 100;
  const leiText = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 }).format(lei);
  const body = rest === 0 ? leiText : `${leiText},${String(rest).padStart(2, "0")}`;
  return `${negative ? "-" : ""}${body} RON`;
}

/** One price, or "de la" the cheapest when the amounts differ. */
export function formatPriceRange(amounts: readonly number[]): string | null {
  const prices = amounts.filter((amount) => Number.isFinite(amount));
  const first = prices[0];
  if (first === undefined) {
    return null;
  }
  let lowest = first;
  let highest = first;
  for (const amount of prices) {
    if (amount < lowest) {
      lowest = amount;
    }
    if (amount > highest) {
      highest = amount;
    }
  }
  if (lowest === highest) {
    return formatRon(lowest);
  }
  return `de la ${formatRon(lowest)}`;
}

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours === 0) {
    return `${remainder} min`;
  }
  if (remainder === 0) {
    return `${hours} h`;
  }
  return `${hours} h ${remainder} min`;
}

export function formatTripCount(count: number): string {
  return count === 1 ? "1 cursă" : `${count} curse`;
}

export function formatSeats(count: number): string {
  return count === 1 ? "1 loc liber" : `${count} locuri libere`;
}

export function formatPeople(count: number): string {
  return count === 1 ? "1 persoană" : `${count} persoane`;
}

export function minutesBetween(depart: string, arrive: string): number {
  const minutes = clockMinutes(arrive) - clockMinutes(depart);
  if (minutes <= 0) {
    throw new Error(`Arrival must be after departure: ${depart}–${arrive}`);
  }
  return minutes;
}

function clockMinutes(value: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    throw new Error(`Invalid time: ${value}`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    throw new Error(`Invalid time: ${value}`);
  }
  return hours * 60 + minutes;
}

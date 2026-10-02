const BUCHAREST_TIME_ZONE = "Europe/Bucharest";

export function todayInBucharest(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUCHAREST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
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

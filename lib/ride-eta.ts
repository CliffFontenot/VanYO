import { isIsoDate } from "@/lib/format";
import { distanceMeters, isLatitude, isLongitude } from "@/lib/phone-position";

const BUCHAREST = "Europe/Bucharest";
const FUTURE_SKEW_MS = 15_000;

/** A fix older than this is not a live van position. */
export const RIDE_POSITION_MAX_AGE_MS = 10 * 60 * 1000;

/** Straight-line speed used for the drop-off estimate. */
export const RIDE_SPEED_KMH = 45;

/** The share link ends this long after the scheduled arrival, unless the run finishes sooner. */
export const RIDE_EXPIRES_AFTER_ARRIVAL_MS = 2 * 60 * 60 * 1000;

export type RideEta = {
  live: boolean;
  arrivalAtMs: number;
};

/** 30+ has no larger number in the report, so the estimate uses 30 minutes. */
export function delayMinutesFromChoice(choice: string | null): number {
  if (choice === "10") {
    return 10;
  }
  if (choice === "20") {
    return 20;
  }
  if (choice === "30+") {
    return 30;
  }
  return 0;
}

export function rideShareExpiresAtMs(scheduledArrivalMs: number): number {
  return scheduledArrivalMs + RIDE_EXPIRES_AFTER_ARRIVAL_MS;
}

export function isLiveRidePosition(recordedAtMs: number, nowMs: number): boolean {
  if (!Number.isFinite(recordedAtMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  const age = nowMs - recordedAtMs;
  return age >= -FUTURE_SKEW_MS && age <= RIDE_POSITION_MAX_AGE_MS;
}

/**
 * ETA is the later of the scheduled arrival plus the reported delay, and now plus
 * the straight-line drive to the drop-off. Without a fresh position, the result is
 * the scheduled arrival and live is false.
 */
export function rideEta(input: {
  nowMs: number;
  scheduledArrivalMs: number;
  delayMinutes: number;
  position: { latitude: number; longitude: number; recordedAtMs: number } | null;
  dropoff: { latitude: number; longitude: number } | null;
}): RideEta {
  const scheduled = input.scheduledArrivalMs;
  const position = input.position;
  const dropoff = input.dropoff;
  if (
    !position ||
    !dropoff ||
    !isLiveRidePosition(position.recordedAtMs, input.nowMs) ||
    !isLatitude(position.latitude) ||
    !isLongitude(position.longitude) ||
    !isLatitude(dropoff.latitude) ||
    !isLongitude(dropoff.longitude)
  ) {
    return { live: false, arrivalAtMs: scheduled };
  }
  const meters = distanceMeters(position, dropoff);
  if (!Number.isFinite(meters) || meters < 0) {
    return { live: false, arrivalAtMs: scheduled };
  }
  const driveMs = (meters / (RIDE_SPEED_KMH * 1000)) * 3_600_000;
  const delayMs = Math.max(0, input.delayMinutes) * 60_000;
  return { live: true, arrivalAtMs: Math.max(scheduled + delayMs, input.nowMs + driveMs) };
}

export function rideUpdatedLabel(recordedAtMs: number, nowMs: number): string {
  const age = nowMs - recordedAtMs;
  const minutes = Number.isFinite(age) ? Math.max(0, Math.floor(age / 60_000)) : 0;
  if (minutes <= 0) {
    return "Actualizat acum mai puțin de 1 min";
  }
  if (minutes === 1) {
    return "Actualizat acum 1 min";
  }
  return `Actualizat acum ${minutes} min`;
}

/** Civil clock in Europe/Bucharest for an absolute instant. */
export function bucharestWallTimeMs(isoDate: string, hhmm: string): number | null {
  if (!isIsoDate(isoDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) {
    return null;
  }
  const [year, month, day] = isoDate.split("-").map(Number);
  const [hour, minute] = hhmm.split(":").map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined
  ) {
    return null;
  }
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const first = utcGuess - zoneOffsetMs(utcGuess);
  return utcGuess - zoneOffsetMs(first);
}

export function formatRideWhen(ms: number, tripDate: string): string {
  const clock = formatRideClock(ms);
  const day = bucharestIsoDate(ms);
  if (day === tripDate) {
    return clock;
  }
  const [year, month, date] = day.split("-");
  return `${clock} · ${date}.${month}.${year}`;
}

function formatRideClock(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BUCHAREST,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

function bucharestIsoDate(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUCHAREST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function zoneOffsetMs(instant: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BUCHAREST,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const value = (type: Intl.DateTimeFormatPartTypes) => {
    const raw = parts.find((part) => part.type === type)?.value ?? "0";
    return Number(raw === "24" ? "0" : raw);
  };
  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );
  return asUtc - instant;
}

import { BRAND_NAME } from "@/lib/brand";
import type { RunCode } from "@/lib/run";
import type { OperatorStatusCode, TripStatus } from "@/lib/trip-status";

/** The follow page polls the public GET route this often. */
export const RIDE_FOLLOW_POLL_MS = 15_000;

export const RIDE_SHARE_UNKNOWN_MESSAGE = "Linkul nu există sau a expirat";
export const RIDE_SHARE_LIMIT_MESSAGE = "Prea multe cereri. Încearcă mai târziu.";
export const RIDE_SHARE_CREATE_FAILED = "Linkul nu a putut fi creat. Încearcă din nou.";
export const RIDE_SHARE_NEEDS_BOARDING = "Mai întâi apasă Vin cu cursa asta.";
export const RIDE_LOCATION_NOT_LIVE = "Locația autobuzului nu este live.";
export const RIDE_ETA_LIVE_CAPTION = "Sosire estimată";
export const RIDE_ETA_SCHEDULED_CAPTION = "Sosire programată";

const STATUS_LABEL = {
  "on-time": "La timp",
  delayed: "Întârziat",
  cancelled: "Anulată",
} as const satisfies Record<OperatorStatusCode, TripStatus["label"]>;

/**
 * Fields a follow link may show. No rider name, phone, payment, boarding id, or trip id.
 * Driver trips send the first name and plate. SAMPLE trips send the operator name instead.
 */
export type RideFollowView = {
  stops: string[];
  date: string;
  dateLabel: string;
  departsAt: string;
  arrivesAt: string;
  statusCode: OperatorStatusCode;
  statusLabel: TripStatus["label"];
  minutesLabel: string | null;
  runCode: RunCode | null;
  sample: boolean;
  live: boolean;
  locationNote: string | null;
  updatedLabel: string | null;
  latitude: number | null;
  longitude: number | null;
  etaCaption: string;
  etaLabel: string;
  driverFirstName: string | null;
  plate: string | null;
  operatorName: string | null;
};

export function driverFirstName(name: string | null): string | null {
  if (!name) {
    return null;
  }
  const first = name.trim().split(/\s+/)[0] ?? "";
  if (!first || first.length > 40) {
    return null;
  }
  return first;
}

export function publicPlate(plate: string | null): string | null {
  if (!plate) {
    return null;
  }
  const cleaned = plate.trim().replace(/\s+/g, " ");
  if (!cleaned || cleaned.length > 16) {
    return null;
  }
  return cleaned;
}

export function whatsAppShareUrl(absoluteUrl: string): string | null {
  if (!/^https?:\/\/[^\s]+$/.test(absoluteUrl)) {
    return null;
  }
  const text = `Urmărește cursa mea ${BRAND_NAME}: ${absoluteUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function isRideFollowView(value: unknown): value is RideFollowView {
  if (!isRecord(value)) {
    return false;
  }
  if (
    !Array.isArray(value.stops) ||
    value.stops.length > 16 ||
    value.stops.some((stop) => typeof stop !== "string" || stop.length > 80)
  ) {
    return false;
  }
  if (!isIsoDate(value.date) || !isClock(value.departsAt) || !isClock(value.arrivesAt)) {
    return false;
  }
  if (!isStatusCode(value.statusCode) || value.statusLabel !== STATUS_LABEL[value.statusCode]) {
    return false;
  }
  if (!isShortText(value.minutesLabel) || !isRunCode(value.runCode) || typeof value.sample !== "boolean") {
    return false;
  }
  if (typeof value.live !== "boolean" || !isShortText(value.locationNote) || !isShortText(value.updatedLabel)) {
    return false;
  }
  if (!isCoord(value.latitude) || !isCoord(value.longitude)) {
    return false;
  }
  if (!isShortText(value.dateLabel) || typeof value.dateLabel !== "string") {
    return false;
  }
  if (typeof value.etaCaption !== "string" || typeof value.etaLabel !== "string" || value.etaLabel.length > 40) {
    return false;
  }
  if (!isShortText(value.driverFirstName) || !isShortText(value.plate) || !isShortText(value.operatorName)) {
    return false;
  }
  return true;
}

function isStatusCode(value: unknown): value is OperatorStatusCode {
  return value === "on-time" || value === "delayed" || value === "cancelled";
}

function isRunCode(value: unknown): value is RunCode | null {
  return value === null || value === "in-progress" || value === "finished";
}

function isClock(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isCoord(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 180);
}

/** Null, or a short string. Rejects anything a payload could use to smuggle extra text. */
function isShortText(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.length > 0 && value.length <= 80);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Shared operator gate. The value never goes to the client. */
export const DRIVE_COOKIE_NAME = "drum-bun-drive";
export const DRIVER_COOKIE_NAME = "drum-bun-driver";
export const DRIVE_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export const PIN_WRONG_ERROR = "PIN greșit.";
export const PIN_EMPTY_ERROR = "Scrie PIN-ul.";
export const PIN_REQUIRED_ERROR = "Introdu PIN-ul.";
export const PIN_LATER_ERROR = "Prea multe încercări. Încearcă mai târziu.";

const COOKIE_VERSION = "v1";
const DRIVER_COOKIE_VERSION = "d1";
const KEY_LABEL = "drum-bun-drive-v1";
const DRIVER_ID_PATTERN =
  /^driver-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_AGE_MS = DRIVE_COOKIE_MAX_AGE_SECONDS * 1000;
const CLOCK_SKEW_MS = 60_000;
const PIN_WINDOW_MS = 10 * 60 * 1000;
const PIN_FAILURE_LIMIT = 5;
const MAX_TOKEN_LENGTH = 512;

type PinBucket = {
  failures: number;
  resetAt: number;
};

type ThrottleState = {
  buckets: Map<string, PinBucket>;
};

const throttleState: ThrottleState = (() => {
  const scope = globalThis as typeof globalThis & {
    __drumBunPinThrottle?: ThrottleState;
  };
  if (!scope.__drumBunPinThrottle) {
    scope.__drumBunPinThrottle = { buckets: new Map() };
  }
  return scope.__drumBunPinThrottle;
})();

/**
 * DRIVE_PIN from the environment. Empty means the pages stay on the name gate.
 * Read through a local binding so the value is not inlined into a client bundle.
 */
export function readConfiguredDrivePin(): string | null {
  const env = process.env;
  const value = env.DRIVE_PIN;
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }
  return value;
}

export function isDriverId(value: string): boolean {
  return DRIVER_ID_PATTERN.test(value);
}

/** SHA-256 both sides so timingSafeEqual always sees equal lengths. */
export function pinsMatch(guess: string, actual: string): boolean {
  const left = createHash("sha256").update(guess, "utf8").digest();
  const right = createHash("sha256").update(actual, "utf8").digest();
  return timingSafeEqual(left, right);
}

export function sealDriveCookie(pin: string, now = Date.now()): string {
  const issuedAt = now;
  const expiresAt = now + MAX_AGE_MS;
  const payload = `${COOKIE_VERSION}.${issuedAt}.${expiresAt}`;
  const signature = sign(pin, payload).toString("base64url");
  return `${payload}.${signature}`;
}

/** Per-driver session. The payload is the driver id, signed the same way as the PIN cookie. */
export function sealDriverCookie(driverId: string, key: string, now = Date.now()): string {
  const payload = `${DRIVER_COOKIE_VERSION}.${driverId}.${now}.${now + MAX_AGE_MS}`;
  const signature = sign(key, payload).toString("base64url");
  return `${payload}.${signature}`;
}

/** Driver id when the HMAC matches and the cookie is inside 30 days. */
export function openDriverCookie(token: string, key: string, now = Date.now()): string | null {
  try {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      return null;
    }
    const parts = token.split(".");
    if (parts.length !== 5) {
      return null;
    }
    const [version, driverId, issuedRaw, expiresRaw, signature] = parts;
    if (
      version !== DRIVER_COOKIE_VERSION ||
      !driverId ||
      !isDriverId(driverId) ||
      !issuedRaw ||
      !expiresRaw ||
      !signature ||
      !/^\d{1,16}$/.test(issuedRaw) ||
      !/^\d{1,16}$/.test(expiresRaw)
    ) {
      return null;
    }
    const issuedAt = Number(issuedRaw);
    const expiresAt = Number(expiresRaw);
    if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt)) {
      return null;
    }
    const payload = `${version}.${driverId}.${issuedRaw}.${expiresRaw}`;
    const expected = sign(key, payload);
    const actual = decodeMac(signature);
    if (!actual || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return null;
    }
    if (expiresAt <= now || issuedAt > now + CLOCK_SKEW_MS) {
      return null;
    }
    if (expiresAt - issuedAt > MAX_AGE_MS + CLOCK_SKEW_MS) {
      return null;
    }
    return driverId;
  } catch {
    return null;
  }
}

/** True only when the HMAC matches the current PIN and the cookie is inside 30 days. */
export function openDriveCookie(token: string, pin: string, now = Date.now()): boolean {
  try {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      return false;
    }
    const parts = token.split(".");
    if (parts.length !== 4) {
      return false;
    }
    const [version, issuedRaw, expiresRaw, signature] = parts;
    if (
      version !== COOKIE_VERSION ||
      !issuedRaw ||
      !expiresRaw ||
      !signature ||
      !/^\d{1,16}$/.test(issuedRaw) ||
      !/^\d{1,16}$/.test(expiresRaw)
    ) {
      return false;
    }
    const issuedAt = Number(issuedRaw);
    const expiresAt = Number(expiresRaw);
    if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt)) {
      return false;
    }
    const payload = `${version}.${issuedRaw}.${expiresRaw}`;
    const expected = sign(pin, payload);
    const actual = decodeMac(signature);
    if (!actual || actual.length !== expected.length) {
      return false;
    }
    if (!timingSafeEqual(actual, expected)) {
      return false;
    }
    if (expiresAt <= now || issuedAt > now + CLOCK_SKEW_MS) {
      return false;
    }
    if (expiresAt - issuedAt > MAX_AGE_MS + CLOCK_SKEW_MS) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function driveCookieOptions(secure: boolean): {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: DRIVE_COOKIE_MAX_AGE_SECONDS,
  };
}

/** Five wrong guesses in ten minutes, then a full ten-minute wait. */
export function pinGuessBlocked(ip: string, now = Date.now()): boolean {
  const current = throttleState.buckets.get(ip);
  if (!current || now >= current.resetAt) {
    return false;
  }
  return current.failures >= PIN_FAILURE_LIMIT;
}

export function recordWrongPin(ip: string, now = Date.now()): void {
  pruneThrottle(now);
  const current = throttleState.buckets.get(ip);
  if (!current || now >= current.resetAt) {
    throttleState.buckets.set(ip, { failures: 1, resetAt: now + PIN_WINDOW_MS });
    return;
  }
  current.failures += 1;
  if (current.failures === PIN_FAILURE_LIMIT) {
    current.resetAt = now + PIN_WINDOW_MS;
  }
}

export function clearWrongPins(ip: string): void {
  throttleState.buckets.delete(ip);
}

/** HMAC key derived from the PIN. A new PIN invalidates every old cookie. */
function sign(pin: string, payload: string): Buffer {
  const key = createHmac("sha256", KEY_LABEL).update(pin, "utf8").digest();
  return createHmac("sha256", key).update(payload, "utf8").digest();
}

function decodeMac(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    return null;
  }
  const buffer = Buffer.from(value, "base64url");
  return buffer.length > 0 ? buffer : null;
}

function pruneThrottle(now: number): void {
  const buckets = throttleState.buckets;
  if (buckets.size < 500) {
    return;
  }
  for (const [ip, bucket] of buckets) {
    if (now >= bucket.resetAt) {
      buckets.delete(ip);
    }
  }
}

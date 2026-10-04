import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { driverOwnsTrip } from "@/lib/drivers";
import {
  DRIVER_COOKIE_NAME,
  DRIVE_COOKIE_NAME,
  PIN_REQUIRED_ERROR,
  openDriveCookie,
  openDriverCookie,
  readConfiguredDrivePin,
} from "@/lib/drive-pin";
import { driverSessionKey } from "@/lib/session-secret";

export type DriveAccess = "open" | "locked" | "unprotected";

/** Dynamic on every request so a later DRIVE_PIN is not baked into a static page. */
export async function readDriveAccess(): Promise<DriveAccess> {
  await connection();
  const pin = readConfiguredDrivePin();
  if (pin === null) {
    return "unprotected";
  }
  const jar = await cookies();
  const token = jar.get(DRIVE_COOKIE_NAME)?.value ?? "";
  if (token && openDriveCookie(token, pin)) {
    return "open";
  }
  return "locked";
}

/** Signed-in driver id, or null. Does not open the shared PIN gate. */
export async function readSignedDriverId(): Promise<string | null> {
  await connection();
  const jar = await cookies();
  const token = jar.get(DRIVER_COOKIE_NAME)?.value ?? "";
  if (!token) {
    return null;
  }
  try {
    return openDriverCookie(token, await driverSessionKey());
  } catch {
    // No key means no driver session. The shared PIN still works.
    return null;
  }
}

/**
 * PIN still opens every drive page. A driver cookie opens only that driver's trip.
 * Admin stays on the shared PIN.
 */
export async function readTripDriveAccess(tripId: string): Promise<DriveAccess> {
  const access = await readDriveAccess();
  if (access !== "locked") {
    return access;
  }
  const driverId = await readSignedDriverId();
  if (driverId && (await driverOwnsTrip(driverId, tripId))) {
    return "open";
  }
  return "locked";
}

/** Null when the action may run. Pass a trip id to allow that trip's driver. Rider actions must not call this. */
export async function driveDeniedMessage(tripId?: string): Promise<string | null> {
  const access = tripId ? await readTripDriveAccess(tripId) : await readDriveAccess();
  if (access === "locked") {
    return PIN_REQUIRED_ERROR;
  }
  return null;
}

export async function requestIsHttps(): Promise<boolean> {
  const headerList = await headers();
  const proto = firstHeader(headerList.get("x-forwarded-proto")).toLowerCase();
  if (proto === "https") {
    return true;
  }
  const forwarded = firstHeader(headerList.get("forwarded"));
  return /(?:^|;)\s*proto=https\b/i.test(forwarded);
}

export async function clientIp(): Promise<string> {
  const headerList = await headers();
  // Vercel sets x-real-ip itself. It is not behind Cloudflare, so cf-connecting-ip there is
  // whatever the client sent and would let anyone dodge the per-IP limits.
  const candidates = process.env.VERCEL
    ? [headerList.get("x-real-ip"), headerList.get("x-forwarded-for")]
    : [
        headerList.get("cf-connecting-ip"),
        headerList.get("x-real-ip"),
        headerList.get("x-forwarded-for"),
      ];
  for (const value of candidates) {
    const ip = firstHeader(value);
    if (ip) {
      return ip.slice(0, 80);
    }
  }
  return "unknown";
}

function firstHeader(value: string | null): string {
  return value?.split(",")[0]?.trim() ?? "";
}

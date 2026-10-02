import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { openDriveCookie, readConfiguredDrivePin, DRIVE_COOKIE_NAME, PIN_REQUIRED_ERROR } from "@/lib/drive-pin";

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

/** Null when the action may run. Rider actions must not call this. */
export async function driveDeniedMessage(): Promise<string | null> {
  const access = await readDriveAccess();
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
  const candidates = [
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

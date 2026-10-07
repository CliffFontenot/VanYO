import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { requestIsHttps } from "@/lib/drive-access";

/** Device cookie. Not an account, a phone number, or an IP address. */
export const RIDER_COOKIE_NAME = "vanyo_rider";

const RIDER_KEY_PATTERN = /^[a-f0-9]{32}$/;
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

export function isRiderKey(value: string): boolean {
  return RIDER_KEY_PATTERN.test(value);
}

export function newRiderKey(): string {
  return randomBytes(16).toString("hex");
}

export async function readRiderKey(): Promise<string | null> {
  const jar = await cookies();
  const value = jar.get(RIDER_COOKIE_NAME)?.value ?? "";
  return isRiderKey(value) ? value : null;
}

/** Create the device cookie when this browser does not have one yet. Call from a Server Action. */
export async function ensureRiderKey(): Promise<string> {
  const existing = await readRiderKey();
  if (existing) {
    return existing;
  }
  const key = newRiderKey();
  const jar = await cookies();
  jar.set(RIDER_COOKIE_NAME, key, {
    httpOnly: true,
    sameSite: "lax",
    secure: await requestIsHttps(),
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
  return key;
}

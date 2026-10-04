"use server";

import { cookies } from "next/headers";
import { requestIsHttps } from "@/lib/drive-access";
import { lookupReferralCode } from "@/lib/referral";
import {
  REFERRAL_COOKIE_NAME,
  REFERRAL_MAX_AGE_SECONDS,
  normalizeReferralCode,
} from "@/lib/referral-code";

/** Sets drum-bun-ref only after the code matches a driver. Does nothing otherwise. */
export async function rememberReferral(code: string): Promise<void> {
  if (typeof code !== "string" || code.length > 16 || !normalizeReferralCode(code)) {
    return;
  }
  const found = await lookupReferralCode(code);
  if (!found) {
    return;
  }
  const jar = await cookies();
  jar.set(REFERRAL_COOKIE_NAME, found, {
    httpOnly: true,
    sameSite: "lax",
    secure: await requestIsHttps(),
    path: "/",
    maxAge: REFERRAL_MAX_AGE_SECONDS,
  });
}

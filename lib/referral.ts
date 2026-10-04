import { cookies } from "next/headers";
import { cache } from "react";
import { query } from "@/lib/db";
import { REFERRAL_COOKIE_NAME, normalizeReferralCode } from "@/lib/referral-code";

/** The code when a driver owns it. Format is checked before the lookup. */
export const lookupReferralCode = cache(async (value: string): Promise<string | null> => {
  const code = normalizeReferralCode(value);
  if (!code) {
    return null;
  }
  const rows = await query(
    (sql) => sql<{ referral_code: string }[]>`
      SELECT referral_code FROM drivers WHERE referral_code = ${code} LIMIT 1
    `,
  );
  return rows[0]?.referral_code ?? null;
});

export const referralFromCookie = cache(async (): Promise<string | null> => {
  const jar = await cookies();
  return lookupReferralCode(jar.get(REFERRAL_COOKIE_NAME)?.value ?? "");
});

/**
 * Cookie first, then a code the rider still has in the form.
 * Pass null to store nothing. Omit the argument to read the cookie.
 */
export async function storedReferralCode(explicit?: string | null): Promise<string | null> {
  if (explicit !== undefined) {
    return explicit ? lookupReferralCode(explicit) : null;
  }
  return referralFromCookie();
}

/** Cookie when it is already set, otherwise the ref submitted with this ride. */
export async function referralForForm(raw: string): Promise<string | null> {
  const fromCookie = await referralFromCookie();
  if (fromCookie) {
    return fromCookie;
  }
  return lookupReferralCode(raw);
}

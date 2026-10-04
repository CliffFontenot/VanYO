/** Same alphabet and length as the codes issued in lib/drivers.ts. */
const REFERRAL_CODE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

export const REFERRAL_COOKIE_NAME = "drum-bun-ref";
export const REFERRAL_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** Uppercase form of a driver referral code, or null when the shape is wrong. */
export function normalizeReferralCode(value: string): string | null {
  const code = value.trim().toUpperCase();
  if (!REFERRAL_CODE.test(code)) {
    return null;
  }
  return code;
}

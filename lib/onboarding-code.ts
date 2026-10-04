import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

const CODE_SPACE = 1_000_000;

export function randomOnboardingCode(): string {
  return randomInt(0, CODE_SPACE).toString().padStart(6, "0");
}

export function sealOnboardingCode(code: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = createHash("sha256").update(`${salt}:${code}`, "utf8").digest("hex");
  return `${salt}:${hash}`;
}

export function onboardingCodeMatches(stored: string, code: string): boolean {
  const splitAt = stored.indexOf(":");
  if (splitAt <= 0) {
    return false;
  }
  const salt = stored.slice(0, splitAt);
  const expected = stored.slice(splitAt + 1);
  if (!/^[0-9a-f]+$/i.test(salt) || !/^[0-9a-f]+$/i.test(expected)) {
    return false;
  }
  const actual = createHash("sha256").update(`${salt}:${code}`, "utf8").digest("hex");
  const left = Buffer.from(expected, "hex");
  const right = Buffer.from(actual, "hex");
  if (left.length === 0 || left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

/** Plain code in the server log only when the tester turns the flag on. Never sent to the browser. */
export function logOnboardingCode(phone: string, code: string): void {
  if (process.env.ONBOARDING_LOG_CODES !== "1") {
    return;
  }
  console.info(`[onboarding] code ${code} for ${phone}`);
}

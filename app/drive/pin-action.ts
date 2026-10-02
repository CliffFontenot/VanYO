"use server";

import { cookies } from "next/headers";
import { clientIp, requestIsHttps } from "@/lib/drive-access";
import {
  DRIVE_COOKIE_NAME,
  PIN_EMPTY_ERROR,
  PIN_LATER_ERROR,
  PIN_WRONG_ERROR,
  clearWrongPins,
  driveCookieOptions,
  pinGuessBlocked,
  pinsMatch,
  readConfiguredDrivePin,
  recordWrongPin,
  sealDriveCookie,
} from "@/lib/drive-pin";

export type PinFormState = {
  error: string | null;
};

const PIN_MAX_LENGTH = 200;

export async function unlockDrivePin(
  _previous: PinFormState,
  formData: FormData,
): Promise<PinFormState> {
  const pin = readConfiguredDrivePin();
  if (pin === null) {
    return { error: null };
  }

  const ip = await clientIp();
  if (pinGuessBlocked(ip)) {
    return { error: PIN_LATER_ERROR };
  }

  const guess = formData.get("pin");
  if (typeof guess !== "string" || guess.length === 0) {
    return { error: PIN_EMPTY_ERROR };
  }
  if (guess.length > PIN_MAX_LENGTH || !pinsMatch(guess, pin)) {
    recordWrongPin(ip);
    if (pinGuessBlocked(ip)) {
      return { error: PIN_LATER_ERROR };
    }
    return { error: PIN_WRONG_ERROR };
  }

  clearWrongPins(ip);
  const jar = await cookies();
  jar.set(DRIVE_COOKIE_NAME, sealDriveCookie(pin), driveCookieOptions(await requestIsHttps()));
  return { error: null };
}

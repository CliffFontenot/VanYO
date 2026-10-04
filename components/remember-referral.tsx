"use client";

import { useEffect } from "react";
import { rememberReferral } from "@/app/trips/referral-action";

/** Asks the server to store a referral code. Renders nothing for the rider. */
export function RememberReferral({ code }: { code: string }) {
  useEffect(() => {
    void rememberReferral(code).catch(() => {
      // A missed cookie must not surface on the rider page.
    });
  }, [code]);
  return null;
}

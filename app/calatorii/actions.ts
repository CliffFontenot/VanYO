"use server";

import { claimRiderPayment } from "@/lib/my-trips";
import { ensureRiderKey, readRiderKey } from "@/lib/rider-key";
import { isPaymentId } from "@/lib/test-payment";

export async function rememberRider(paymentId?: string): Promise<{ created: boolean }> {
  const existing = await readRiderKey();
  const key = await ensureRiderKey();
  let claimed = false;
  if (paymentId && isPaymentId(paymentId)) {
    claimed = await claimRiderPayment(paymentId, key);
  }
  return { created: !existing || claimed };
}

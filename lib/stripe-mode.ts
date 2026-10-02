import { connection } from "next/server";
import { readStripeSecretKey } from "@/lib/stripe-key";

/** Request-time check so a build without the key cannot freeze the local button. */
export async function isStripeCheckoutEnabled(): Promise<boolean> {
  await connection();
  return readStripeSecretKey() !== null;
}

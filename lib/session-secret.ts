import { randomBytes } from "node:crypto";
import { query } from "@/lib/db";

const DRIVER_KEY_NAME = "driver-session-key";

type KeyScope = typeof globalThis & { __drumBunDriverKey?: Promise<string> };

/**
 * HMAC key for driver session cookies. Anyone can sign up and hold a driver cookie, so the key
 * must not be the short DRIVE_PIN (an offline guess would reveal the PIN). It is 32 random bytes,
 * created once and kept in Postgres, so the Mac and Vercel share it and no env var is needed.
 */
export function driverSessionKey(): Promise<string> {
  const scope = globalThis as KeyScope;
  if (!scope.__drumBunDriverKey) {
    scope.__drumBunDriverKey = loadDriverKey().catch((error: unknown) => {
      scope.__drumBunDriverKey = undefined;
      throw error;
    });
  }
  return scope.__drumBunDriverKey;
}

async function loadDriverKey(): Promise<string> {
  const fresh = randomBytes(32).toString("base64url");
  await query(
    (sql) => sql`
      INSERT INTO app_secrets (name, value, created_at)
      VALUES (${DRIVER_KEY_NAME}, ${fresh}, now())
      ON CONFLICT (name) DO NOTHING
    `,
  );
  const rows = await query(
    (sql) => sql<{ value: string }[]>`SELECT value FROM app_secrets WHERE name = ${DRIVER_KEY_NAME}`,
  );
  const value = rows[0]?.value;
  if (!value || value.length < 32) {
    throw new Error("Driver session key is missing.");
  }
  return value;
}

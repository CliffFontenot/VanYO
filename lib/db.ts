import postgres from "postgres";
import { ensureSchema } from "@/lib/schema";

export const MISSING_DATABASE_URL =
  "DATABASE_URL is missing. Set it in .env.local.";

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

// One pool per process. Next can load this module in more than one server bundle,
// and the Supabase session pooler allows only a few connections.
type DbState = { client: Sql | null; schemaTask: Promise<void> | null };
const state: DbState = (() => {
  const scope = globalThis as typeof globalThis & { __drumBunDb?: DbState };
  if (!scope.__drumBunDb) {
    scope.__drumBunDb = { client: null, schemaTask: null };
  }
  return scope.__drumBunDb;
})();

export function getSql(): Sql {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error(MISSING_DATABASE_URL);
  }
  if (!state.client) {
    try {
      // Vercel's DATABASE_URL must be the Supabase transaction pooler URI (port 6543); the Mac can keep the session pooler.
      state.client = postgres(url, {
        prepare: false,
        max: process.env.VERCEL ? 1 : 5,
        idle_timeout: 20,
        connect_timeout: 10,
        onnotice: () => undefined,
      });
    } catch (error) {
      throw sanitizeDbError(error);
    }
  }
  return state.client;
}

/** Create every table when it is missing. Safe to call more than once. */
export function ensureDatabase(): Promise<void> {
  if (!state.schemaTask) {
    state.schemaTask = createSchema().catch((error: unknown) => {
      state.schemaTask = null;
      throw sanitizeDbError(error);
    });
  }
  return state.schemaTask;
}

export async function query<T>(run: (sql: Sql) => Promise<T>): Promise<T> {
  try {
    await ensureDatabase();
    return await run(getSql());
  } catch (error) {
    throw sanitizeDbError(error);
  }
}

export async function transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    await ensureDatabase();
    return (await getSql().begin(run)) as T;
  } catch (error) {
    throw sanitizeDbError(error);
  }
}

export async function closeDatabase(): Promise<void> {
  const current = state.client;
  state.client = null;
  state.schemaTask = null;
  if (current) {
    await current.end({ timeout: 5 });
  }
}

async function createSchema(): Promise<void> {
  await ensureSchema(getSql());
}

export function sanitizeDbError(error: unknown): Error {
  if (error instanceof Error && error.message === MISSING_DATABASE_URL) {
    return error;
  }
  const blob = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  if (
    blob.includes("://") ||
    blob.includes("DATABASE_URL") ||
    blob.includes("postgres://") ||
    blob.includes("postgresql://")
  ) {
    return new Error("Could not connect to Postgres. Check DATABASE_URL in .env.local.");
  }
  return error instanceof Error ? error : new Error("Could not connect to Postgres. Check DATABASE_URL in .env.local.");
}

import postgres from "postgres";
import { ensureSchema } from "@/lib/schema";

export const MISSING_DATABASE_URL =
  "DATABASE_URL is missing. Set it in .env.local.";

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

// One pool per process. Next can load this module in more than one server bundle,
// and the Supabase session pooler allows only a few connections.
type DbState = {
  client: Sql | null;
  schemaTask: Promise<void> | null;
  active: number;
  waiting: (() => void)[];
};
const state: DbState = (() => {
  const scope = globalThis as typeof globalThis & { __drumBunDb?: DbState };
  if (!scope.__drumBunDb) {
    scope.__drumBunDb = { client: null, schemaTask: null, active: 0, waiting: [] };
  }
  return scope.__drumBunDb;
})();

/** A query or transaction that takes longer than this fails instead of hanging the request. */
const QUERY_TIMEOUT_MS = 15_000;

/**
 * Supabase's transaction pooler (Supavisor, port 6543) loses replies to queries that postgres.js
 * pipelines on one connection, so the request hangs forever. On it, run at most `max` operations at
 * once so every query gets a connection of its own. The session pooler on the Mac pipelines fine.
 */
function usesTransactionPooler(url: string): boolean {
  if (process.env.VERCEL) {
    return true;
  }
  try {
    return new URL(url).port === "6543";
  } catch {
    return false;
  }
}

function poolSize(): number {
  return process.env.VERCEL ? 3 : 5;
}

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
        max: poolSize(),
        idle_timeout: 20,
        connect_timeout: 10,
        max_lifetime: 60 * 30,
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
    return await gated(() => run(getSql()));
  } catch (error) {
    throw sanitizeDbError(error);
  }
}

export async function transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    await ensureDatabase();
    return await gated(async () => (await getSql().begin(run)) as T);
  } catch (error) {
    throw sanitizeDbError(error);
  }
}

/** Limit in-flight work on the transaction pooler, and never wait on the database forever. */
async function gated<T>(work: () => Promise<T>): Promise<T> {
  const limit = usesTransactionPooler(process.env.DATABASE_URL ?? "");
  if (limit) {
    await acquireSlot();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          // A lost reply poisons its connection, so start a fresh pool for the next request.
          void resetPool();
          reject(new Error(`Database query timed out after ${QUERY_TIMEOUT_MS / 1000}s.`));
        }, QUERY_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    if (limit) {
      releaseSlot();
    }
  }
}

async function acquireSlot(): Promise<void> {
  if (state.active < poolSize()) {
    state.active += 1;
    return;
  }
  await new Promise<void>((resolve) => state.waiting.push(resolve));
}

function releaseSlot(): void {
  const next = state.waiting.shift();
  if (next) {
    next();
    return;
  }
  state.active = Math.max(0, state.active - 1);
}

async function resetPool(): Promise<void> {
  const current = state.client;
  state.client = null;
  if (current) {
    await current.end({ timeout: 0 }).catch(() => undefined);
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
  if (error instanceof Error && error.message.startsWith("Database query timed out")) {
    console.error(`[db] ${error.message}`);
    return error;
  }
  const code = errorCode(error);
  const detail = scrubDbText(error instanceof Error ? error.message : String(error));
  // Log the real cause (for example 28P01 password failed, XX000 max clients) without the URL.
  console.error(`[db] ${code ?? "no code"}: ${detail}`);
  return new Error(`Could not connect to Postgres (${code ?? "no code"}: ${detail}). Check DATABASE_URL.`);
}

function errorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? code : null;
  }
  return null;
}

/** Remove the connection string and its user, password and host from a driver message. */
function scrubDbText(text: string): string {
  let out = text.replace(/postgres(?:ql)?:\/\/\S+/gi, "[db-url]");
  const url = process.env.DATABASE_URL?.trim();
  if (url) {
    out = out.split(url).join("[db-url]");
    try {
      const parsed = new URL(url);
      for (const part of [decodeURIComponent(parsed.password), parsed.password, parsed.hostname, decodeURIComponent(parsed.username)]) {
        if (part && part.length >= 4) {
          out = out.split(part).join("[redacted]");
        }
      }
    } catch {
      // Unparsable URL: the generic replacement above is all we can do.
    }
  }
  return out.slice(0, 300);
}

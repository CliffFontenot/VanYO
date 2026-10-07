import { readFileSync } from "node:fs";
import { join } from "node:path";
import type postgres from "postgres";
import { CORRIDOR_STOP_PINS } from "@/lib/ocazie";
import { normalizeStopName } from "@/lib/stop-name";

type Sql = postgres.Sql;

/** Static DDL. Startup and the import script create any table that is missing. */
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS catalog (
    id text PRIMARY KEY,
    label text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS stops (
    id text PRIMARY KEY,
    city_id text NOT NULL,
    name text NOT NULL,
    label text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS operators (
    id text PRIMARY KEY,
    name text NOT NULL,
    label text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS trips (
    id text PRIMARY KEY,
    label text NOT NULL,
    day_offset integer,
    service_date text,
    from_stop_id text NOT NULL,
    to_stop_id text NOT NULL,
    departs_at text NOT NULL,
    arrives_at text NOT NULL,
    price_ron integer NOT NULL,
    operator_id text,
    operator_name text,
    seats_left integer NOT NULL,
    location_url text,
    CHECK (label IN ('SAMPLE', 'OPERATOR')),
    CHECK (seats_left >= 0),
    CHECK (price_ron >= 0)
  )`,
  `CREATE TABLE IF NOT EXISTS boardings (
    id text PRIMARY KEY,
    trip_id text NOT NULL,
    trip_date text NOT NULL,
    name text NOT NULL,
    name_key text NOT NULL,
    stop_id text NOT NULL,
    source text NOT NULL,
    reported_at text NOT NULL,
    UNIQUE (trip_id, trip_date, name_key)
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
    id text PRIMARY KEY,
    label text NOT NULL,
    subject text NOT NULL,
    subject_id text NOT NULL,
    trip_id text NOT NULL,
    trip_date text NOT NULL,
    amount_ron integer NOT NULL,
    headcount integer NOT NULL,
    status text NOT NULL,
    paid_at text,
    cancelled_at text,
    stripe_session_id text,
    UNIQUE (subject, subject_id),
    CHECK (label = 'TEST'),
    CHECK (amount_ron >= 1),
    CHECK (headcount >= 1)
  )`,
  `CREATE INDEX IF NOT EXISTS payments_trip_date_idx ON payments (trip_id, trip_date)`,
  `CREATE TABLE IF NOT EXISTS positions (
    trip_id text PRIMARY KEY,
    latitude double precision NOT NULL,
    longitude double precision NOT NULL,
    recorded_at text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS locations (
    trip_id text PRIMARY KEY,
    url text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ocasii (
    id text PRIMARY KEY,
    name text NOT NULL,
    headcount integer NOT NULL,
    note text NOT NULL,
    latitude double precision NOT NULL,
    longitude double precision NOT NULL,
    pin_source text NOT NULL,
    status text NOT NULL,
    accepted_trip_id text,
    ignored_trip_ids jsonb NOT NULL,
    created_at text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS operator_statuses (
    id text PRIMARY KEY,
    seq integer GENERATED ALWAYS AS IDENTITY UNIQUE,
    trip_id text NOT NULL,
    trip_date text NOT NULL,
    code text NOT NULL,
    source text NOT NULL,
    updated_at text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS run_states (
    id text PRIMARY KEY,
    seq integer GENERATED ALWAYS AS IDENTITY UNIQUE,
    trip_id text NOT NULL,
    trip_date text NOT NULL,
    code text NOT NULL,
    source text NOT NULL,
    updated_at text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS delay_reports (
    id text PRIMARY KEY,
    seq integer GENERATED ALWAYS AS IDENTITY UNIQUE,
    trip_id text NOT NULL,
    trip_date text NOT NULL,
    choice text NOT NULL,
    source text NOT NULL,
    reported_at text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS drivers (
    id text PRIMARY KEY,
    phone text NOT NULL UNIQUE,
    name text,
    plate text,
    seats integer,
    referral_code text NOT NULL UNIQUE,
    referred_by_driver_id text,
    operator_id text,
    created_at timestamptz NOT NULL,
    CHECK (seats IS NULL OR (seats >= 1 AND seats <= 80))
  )`,
  `CREATE TABLE IF NOT EXISTS phone_codes (
    id text PRIMARY KEY,
    phone text NOT NULL,
    code_hash text NOT NULL,
    ip text NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS phone_codes_phone_created_idx ON phone_codes (phone, created_at)`,
  `CREATE INDEX IF NOT EXISTS phone_codes_ip_created_idx ON phone_codes (ip, created_at)`,
  `CREATE TABLE IF NOT EXISTS driver_routes (
    id text PRIMARY KEY,
    driver_id text NOT NULL,
    direction text NOT NULL,
    weekdays text NOT NULL,
    departs_at text NOT NULL,
    price_ron integer NOT NULL,
    status text NOT NULL,
    created_at timestamptz NOT NULL,
    CHECK (direction IN ('outbound', 'return')),
    CHECK (status IN ('pending', 'approved', 'rejected')),
    CHECK (price_ron >= 1 AND price_ron <= 999)
  )`,
  `CREATE INDEX IF NOT EXISTS driver_routes_driver_idx ON driver_routes (driver_id, status)`,
  `CREATE TABLE IF NOT EXISTS app_secrets (
    name text PRIMARY KEY,
    value text NOT NULL,
    created_at timestamptz NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS driver_route_stops (
    route_id text NOT NULL,
    position integer NOT NULL,
    stop_id text NOT NULL,
    PRIMARY KEY (route_id, position)
  )`,
] as const;

/**
 * Columns on tables that already exist. They stay out of RELATIONS so a later boot
 * still skips the heavier CREATE INDEX path, and they run after the new tables exist.
 * referral_code stores the driver code a rider arrived with. It is not a payout.
 */
const COLUMN_UPDATES = [
  `ALTER TABLE stops ADD COLUMN IF NOT EXISTS latitude double precision`,
  `ALTER TABLE stops ADD COLUMN IF NOT EXISTS longitude double precision`,
  `ALTER TABLE stops ADD COLUMN IF NOT EXISTS name_key text`,
  `ALTER TABLE trips ADD COLUMN IF NOT EXISTS status text`,
  `ALTER TABLE trips ADD COLUMN IF NOT EXISTS driver_id text`,
  `ALTER TABLE trips ADD COLUMN IF NOT EXISTS route_id text`,
  `ALTER TABLE boardings ADD COLUMN IF NOT EXISTS referral_code text`,
  `ALTER TABLE payments ADD COLUMN IF NOT EXISTS referral_code text`,
  `CREATE INDEX IF NOT EXISTS stops_name_key_idx ON stops (name_key)`,
  `CREATE INDEX IF NOT EXISTS trips_driver_id_idx ON trips (driver_id)`,
  `CREATE INDEX IF NOT EXISTS trips_route_id_idx ON trips (route_id)`,
  `DO $$
   BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trips_status_check') THEN
       ALTER TABLE trips ADD CONSTRAINT trips_status_check
         CHECK (status IS NULL OR status IN ('pending', 'approved', 'rejected'));
     END IF;
   END $$`,
] as const;

/** Table and index names created above, for the cheap existence check. */
const RELATIONS = STATEMENTS.map((statement) => /IF NOT EXISTS (\w+)/.exec(statement)?.[1]).filter(
  (name): name is string => Boolean(name),
);

/**
 * SQL files run in order, once each. A later boot only reads the marker id.
 * departures-v1 creates schema_migrations, so it stays first.
 */
const SQL_MIGRATIONS = [
  { id: "departures-v1", file: "departures.sql" },
  { id: "ride-shares-v1", file: "ride-shares.sql" },
  { id: "route-waitlist-v1", file: "route-waitlist.sql" },
  { id: "pickup-points-v1", file: "pickup-points.sql" },
  { id: "segment-fares-v1", file: "segment-fares.sql" },
  { id: "localities-push-v1", file: "localities-push.sql" },
  { id: "receipts-rebook-stats-v1", file: "receipts-rebook-stats.sql" },
  { id: "booking-fee-charged-v1", file: "booking-fee-charged.sql" },
] as const;

export async function ensureSchema(sql: Sql): Promise<void> {
  // Every cold start runs this. Skip the DDL (CREATE INDEX takes a table lock) when all exist.
  const [found] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = current_schema() AND c.relname IN ${sql(RELATIONS)}
  `;
  if (!found || found.n !== RELATIONS.length) {
    for (const statement of STATEMENTS) {
      await sql.unsafe(statement);
    }
  }
  if (!(await columnUpdatesApplied(sql))) {
    for (const statement of COLUMN_UPDATES) {
      await sql.unsafe(statement);
    }
  }
  await applySqlMigrations(sql);
  await backfillCorridorStopPins(sql);
}

/** Each file is skipped once its schema_migrations row exists, so boot does not lock tables again. */
async function applySqlMigrations(sql: Sql): Promise<void> {
  for (const migration of SQL_MIGRATIONS) {
    await applySqlMigration(sql, migration.id, migration.file);
  }
}

async function applySqlMigration(sql: Sql, id: string, file: string): Promise<void> {
  if (await migrationApplied(sql, id)) {
    return;
  }
  const source = readFileSync(join(process.cwd(), "sql", file), "utf8");
  const statements = sqlStatements(source);
  await sql.begin(async (tx) => {
    // Two cold starts (Mac and Vercel, or two lambdas) may race here. One waits, then sees the marker.
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`drum-bun-migration:${id}`}))`;
    if (await migrationApplied(tx as unknown as Sql, id)) {
      return;
    }
    // ALTER TABLE needs a short exclusive lock. Give up instead of queueing every reader behind it.
    await tx.unsafe("SET LOCAL lock_timeout = '5s'");
    for (const statement of statements) {
      await tx.unsafe(statement);
    }
    await tx`
      INSERT INTO schema_migrations (id, applied_at)
      VALUES (${id}, now())
      ON CONFLICT (id) DO NOTHING
    `;
  });
}

async function migrationApplied(sql: Sql, id: string): Promise<boolean> {
  const [rel] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = current_schema() AND c.relname = 'schema_migrations'
  `;
  if (!rel || rel.n === 0) {
    return false;
  }
  const [row] = await sql<{ id: string }[]>`
    SELECT id FROM schema_migrations WHERE id = ${id}
  `;
  return Boolean(row);
}

function sqlStatements(source: string): string[] {
  return source
    .split(";")
    .map((part) =>
      part
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((statement) => statement.length > 0);
}

/** ALTER TABLE locks the table even when the column exists, so check the catalog first. */
async function columnUpdatesApplied(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ columns: number; indexes: number; checks: number }[]>`
    SELECT
      (SELECT count(*)::int FROM information_schema.columns
        WHERE table_schema = current_schema() AND (table_name, column_name) IN (
          ('stops', 'latitude'), ('stops', 'longitude'), ('stops', 'name_key'),
          ('trips', 'status'), ('trips', 'driver_id'), ('trips', 'route_id'),
          ('boardings', 'referral_code'), ('payments', 'referral_code'))) AS columns,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
        WHERE ns.nspname = current_schema()
          AND c.relname IN ('stops_name_key_idx', 'trips_driver_id_idx', 'trips_route_id_idx')) AS indexes,
      (SELECT count(*)::int FROM pg_constraint WHERE conname = 'trips_status_check') AS checks
  `;
  return Boolean(row && row.columns === 8 && row.indexes === 3 && row.checks === 1);
}

/** Sample corridor stops need a pin so a new stop within 150 m can reuse them. */
async function backfillCorridorStopPins(sql: Sql): Promise<void> {
  const ids = Object.keys(CORRIDOR_STOP_PINS);
  const rows = await sql<{ id: string; name: string }[]>`
    SELECT id, name FROM stops
    WHERE id IN ${sql(ids)} AND (latitude IS NULL OR longitude IS NULL OR name_key IS NULL)
  `;
  for (const row of rows) {
    const pin = CORRIDOR_STOP_PINS[row.id as keyof typeof CORRIDOR_STOP_PINS];
    if (!pin) {
      continue;
    }
    const nameKey = normalizeStopName(row.name);
    await sql`
      UPDATE stops
      SET
        latitude = COALESCE(latitude, ${pin.latitude}),
        longitude = COALESCE(longitude, ${pin.longitude}),
        name_key = COALESCE(name_key, ${nameKey})
      WHERE id = ${row.id}
        AND (latitude IS NULL OR longitude IS NULL OR name_key IS NULL)
    `;
  }
}

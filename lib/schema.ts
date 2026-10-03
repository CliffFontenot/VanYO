import type postgres from "postgres";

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
] as const;

/** Table and index names created above, for the cheap existence check. */
const RELATIONS = STATEMENTS.map((statement) => /IF NOT EXISTS (\w+)/.exec(statement)?.[1]).filter(
  (name): name is string => Boolean(name),
);

export async function ensureSchema(sql: Sql): Promise<void> {
  // Every cold start runs this. Skip the DDL (CREATE INDEX takes a table lock) when all exist.
  const [found] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = current_schema() AND c.relname IN ${sql(RELATIONS)}
  `;
  if (found && found.n === RELATIONS.length) {
    return;
  }
  for (const statement of STATEMENTS) {
    await sql.unsafe(statement);
  }
}

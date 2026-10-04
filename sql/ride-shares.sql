-- Applied once, after departures-v1. Marker id: ride-shares-v1.
-- The private follow token is never stored. token_hash is its SHA-256 hex digest.
-- A boarding keeps its 3 newest links, so reloading the payment page does not kill a link already shared.

CREATE TABLE IF NOT EXISTS ride_shares (
  token_hash text PRIMARY KEY,
  boarding_id text NOT NULL,
  trip_id text NOT NULL,
  trip_date text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CHECK (trip_date ~ '^\d{4}-\d{2}-\d{2}$')
);

CREATE INDEX IF NOT EXISTS ride_shares_boarding_idx ON ride_shares (boarding_id, created_at);

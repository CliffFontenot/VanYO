-- Applied once, after ride-shares-v1. Marker id: route-waitlist-v1.
-- One row is a request to be told when a route starts. The IP is a salted SHA-256, never the address.
-- The app removes rows older than 12 months. This file does not change existing tables.

CREATE TABLE IF NOT EXISTS route_waitlist (
  id text PRIMARY KEY,
  from_place text NOT NULL,
  to_place text NOT NULL,
  phone text,
  email text,
  note text,
  consent_at timestamptz NOT NULL,
  ip_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  CHECK (from_place ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CHECK (to_place ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CHECK (char_length(from_place) BETWEEN 1 AND 64),
  CHECK (char_length(to_place) BETWEEN 1 AND 64),
  CHECK (from_place <> to_place),
  CHECK (phone IS NOT NULL OR email IS NOT NULL),
  CHECK (phone IS NULL OR phone ~ '^[+]40[237][0-9]{8}$'),
  CHECK (email IS NULL OR (char_length(email) <= 120 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  CHECK (note IS NULL OR char_length(note) <= 500),
  CHECK (ip_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS route_waitlist_ip_created_idx ON route_waitlist (ip_hash, created_at);

CREATE INDEX IF NOT EXISTS route_waitlist_route_created_idx ON route_waitlist (from_place, to_place, created_at);

CREATE INDEX IF NOT EXISTS route_waitlist_created_idx ON route_waitlist (created_at);

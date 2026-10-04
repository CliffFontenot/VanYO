-- Applied once, after segment-fares-v1. Marker id: localities-push-v1.
-- Locality ids on the waitlist, demand counts, and web-push subscriptions.
-- rider_hash is a salted SHA-256. This file stores no raw IP, phone, or email.
-- Nothing here rewrites or deletes existing rows.

ALTER TABLE route_waitlist ADD COLUMN IF NOT EXISTS from_locality_id text;

ALTER TABLE route_waitlist ADD COLUMN IF NOT EXISTS to_locality_id text;

CREATE TABLE IF NOT EXISTS locality_demand (
  driver_id text NOT NULL,
  departure_id text NOT NULL,
  locality_id text NOT NULL,
  service_day text NOT NULL,
  rider_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (driver_id, departure_id, locality_id, service_day, rider_hash),
  CHECK (char_length(locality_id) BETWEEN 5 AND 40),
  CHECK (service_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CHECK (rider_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS locality_demand_driver_day_idx
  ON locality_demand (driver_id, locality_id, service_day);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id text PRIMARY KEY,
  role text NOT NULL,
  driver_id text,
  locality_id text,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL,
  last_sent_at timestamptz,
  CHECK (role IN ('driver', 'rider')),
  CHECK (
    (role = 'driver' AND driver_id IS NOT NULL AND locality_id IS NULL)
    OR (role = 'rider' AND locality_id IS NOT NULL AND driver_id IS NULL)
  ),
  CHECK (driver_id IS NULL OR char_length(driver_id) BETWEEN 1 AND 80),
  CHECK (locality_id IS NULL OR char_length(locality_id) BETWEEN 5 AND 40),
  CHECK (char_length(endpoint) BETWEEN 12 AND 2000),
  CHECK (endpoint LIKE 'https://%'),
  CHECK (char_length(p256dh) BETWEEN 8 AND 200),
  CHECK (char_length(auth) BETWEEN 8 AND 200)
);

CREATE INDEX IF NOT EXISTS push_subscriptions_driver_idx
  ON push_subscriptions (driver_id)
  WHERE driver_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS push_subscriptions_locality_idx
  ON push_subscriptions (locality_id)
  WHERE locality_id IS NOT NULL;

-- One driver alert per locality per Bucharest day, and one rider alert per locality ever.
CREATE TABLE IF NOT EXISTS push_claims (
  claim_key text PRIMARY KEY,
  created_at timestamptz NOT NULL,
  CHECK (char_length(claim_key) BETWEEN 8 AND 160)
);

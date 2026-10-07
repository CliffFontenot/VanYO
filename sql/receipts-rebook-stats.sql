-- Applied once. Rider device keys, a card summary, and driver online events.
-- Payments stay TEST. This file does not change charged amounts.

ALTER TABLE payments ADD COLUMN IF NOT EXISTS rider_key text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_brand text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_last4 text;
ALTER TABLE boardings ADD COLUMN IF NOT EXISTS rider_key text;

CREATE INDEX IF NOT EXISTS payments_rider_key_idx ON payments (rider_key);
CREATE INDEX IF NOT EXISTS boardings_rider_key_idx ON boardings (rider_key);

CREATE TABLE IF NOT EXISTS driver_activity (
  id text PRIMARY KEY,
  driver_id text NOT NULL,
  trip_id text NOT NULL,
  service_day text NOT NULL,
  kind text NOT NULL,
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  label text NOT NULL DEFAULT 'LIVE',
  CHECK (kind IN ('online', 'gps')),
  CHECK (label IN ('SAMPLE', 'LIVE')),
  CHECK (service_day ~ '^\d{4}-\d{2}-\d{2}$')
);

CREATE INDEX IF NOT EXISTS driver_activity_day_idx ON driver_activity (service_day, driver_id);

CREATE UNIQUE INDEX IF NOT EXISTS driver_activity_gps_day_idx
  ON driver_activity (driver_id, service_day)
  WHERE kind = 'gps';

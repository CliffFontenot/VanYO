-- Applied once, after pickup-points-v1. Marker id: segment-fares-v1.
-- Overrides store only cells a driver changed. Null stop columns keep the old
-- whole-trip behaviour: a boarding rides to the end, a payment covers the trip.
-- Nothing here rewrites existing rows.

CREATE TABLE IF NOT EXISTS departure_segment_fares (
  departure_id text NOT NULL,
  from_stop_id text NOT NULL,
  to_stop_id text NOT NULL,
  price_ron integer NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (departure_id, from_stop_id, to_stop_id),
  CHECK (price_ron >= 1 AND price_ron <= 999)
);

ALTER TABLE boardings ADD COLUMN IF NOT EXISTS to_stop_id text;

ALTER TABLE payments ADD COLUMN IF NOT EXISTS from_stop_id text;

ALTER TABLE payments ADD COLUMN IF NOT EXISTS to_stop_id text;

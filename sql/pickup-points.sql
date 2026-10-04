-- Applied once, after route-waitlist-v1. Marker id: pickup-points-v1.
-- review_status null means an existing or catalog stop, treated as approved.
-- A driver pickup point starts as 'pending'. This file does not rewrite existing rows.
-- created_ip_hash is a salted SHA-256 of the address, never the address itself.

ALTER TABLE stops ADD COLUMN IF NOT EXISTS review_status text;

ALTER TABLE stops ADD COLUMN IF NOT EXISTS created_by_driver_id text;

ALTER TABLE stops ADD COLUMN IF NOT EXISTS created_at timestamptz;

ALTER TABLE stops ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

ALTER TABLE stops ADD COLUMN IF NOT EXISTS created_ip_hash text;

CREATE INDEX IF NOT EXISTS stops_pending_review_idx
  ON stops (created_at DESC)
  WHERE review_status = 'pending';

CREATE INDEX IF NOT EXISTS stops_pickup_driver_day_idx
  ON stops (created_by_driver_id, created_at)
  WHERE created_by_driver_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS stops_pickup_ip_day_idx
  ON stops (created_ip_hash, created_at)
  WHERE created_ip_hash IS NOT NULL;

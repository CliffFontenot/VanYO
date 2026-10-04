-- Applied once by the app. Every statement is safe to run again.
-- Existing trips that already have a boarding or a payment are left unchanged.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id text PRIMARY KEY,
  applied_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS driver_departures (
  id text PRIMARY KEY,
  route_id text NOT NULL,
  position integer NOT NULL,
  weekdays text NOT NULL,
  departs_at text NOT NULL,
  price_ron integer NOT NULL,
  created_at timestamptz NOT NULL,
  CHECK (position >= 0),
  CHECK (price_ron >= 1 AND price_ron <= 999)
);

CREATE INDEX IF NOT EXISTS driver_departures_route_idx ON driver_departures (route_id, position);

CREATE TABLE IF NOT EXISTS driver_departure_stops (
  departure_id text NOT NULL,
  position integer NOT NULL,
  stop_id text NOT NULL,
  PRIMARY KEY (departure_id, position)
);

CREATE TABLE IF NOT EXISTS osm_cache (
  cache_key text PRIMARY KEY,
  payload jsonb NOT NULL,
  fetched_at timestamptz NOT NULL
);

ALTER TABLE trips ADD COLUMN IF NOT EXISTS departure_id text;

CREATE INDEX IF NOT EXISTS trips_departure_id_idx ON trips (departure_id);

-- One departure per existing direction. The id is derived from the route so a second run inserts nothing.
INSERT INTO driver_departures (id, route_id, position, weekdays, departs_at, price_ron, created_at)
SELECT 'dep-' || r.id, r.id, 0, r.weekdays, r.departs_at, r.price_ron, r.created_at
FROM driver_routes r
WHERE NOT EXISTS (
  SELECT 1 FROM driver_departures d WHERE d.route_id = r.id
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO driver_departure_stops (departure_id, position, stop_id)
SELECT 'dep-' || rs.route_id, rs.position, rs.stop_id
FROM driver_route_stops rs
WHERE EXISTS (
  SELECT 1 FROM driver_departures d WHERE d.id = 'dep-' || rs.route_id
)
ON CONFLICT (departure_id, position) DO NOTHING;

-- Link trips to that departure. Skip any trip that already has a boarding or a payment.
UPDATE trips t
SET departure_id = 'dep-' || t.route_id
WHERE t.label = 'OPERATOR'
  AND t.route_id IS NOT NULL
  AND t.departure_id IS NULL
  AND EXISTS (
    SELECT 1 FROM driver_departures d WHERE d.id = 'dep-' || t.route_id
  )
  AND NOT EXISTS (
    SELECT 1 FROM boardings b WHERE b.trip_id = t.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM payments p WHERE p.trip_id = t.id
  );

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { OPERATOR_LABEL, SAMPLE_LABEL, parseCatalog } from "@/lib/catalog-shared";
import { CORRIDOR_STOP_PINS } from "@/lib/ocazie";
import { normalizeStopName } from "@/lib/stop-name";
import { parseOperatorTrips } from "@/lib/departures";
import { closeDatabase, sanitizeDbError, transaction } from "@/lib/db";
import { boardingNameKey, boardingsFromJson } from "@/lib/boardings";
import { locationsFromJson } from "@/lib/locations";
import { ocasiiFromJson } from "@/lib/ocasii";
import { operatorStatusesFromJson } from "@/lib/operator-status";
import { paymentsFromJson } from "@/lib/payments";
import { positionsFromJson } from "@/lib/positions";
import { delayReportsFromJson } from "@/lib/reports";
import { runStatesFromJson } from "@/lib/run-state";

const dataDir = path.join(process.cwd(), "data");

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error("DATABASE_URL is missing. Set it in .env.local.");
  }

  const catalogJson = await readJson("catalog.json");
  const catalog = parseCatalog(catalogJson);
  const operatorTrips = parseOperatorTrips(recordField(catalogJson, "operatorTrips"));
  const boardings = boardingsFromJson(await readText("boardings.json"));
  const payments = paymentsFromJson(await readText("payments.json"));
  const positions = lastPositionPerTrip(positionsFromJson(await readText("positions.json")));
  const locations = locationsFromJson(await readText("locations.json"));
  const ocasii = ocasiiFromJson(await readText("ocasii.json"));
  const statuses = operatorStatusesFromJson(await readText("operator-status.json"));
  const runs = runStatesFromJson(await readText("run-state.json"));
  const reports = delayReportsFromJson(await readText("reports.json"));

  const counts = await transaction(async (tx) => {
    const summary: Record<string, string> = {};
    summary.catalog = await tally([
      () => tx`
        INSERT INTO catalog (id, label)
        VALUES (${"main"}, ${SAMPLE_LABEL})
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `,
    ]);
    summary.stops = await tally(
      catalog.stops.map(
        (stop) => () => {
          const pin = CORRIDOR_STOP_PINS[stop.id];
          return tx`
            INSERT INTO stops (id, city_id, name, label, latitude, longitude, name_key)
            VALUES (
              ${stop.id}, ${stop.cityId}, ${stop.name}, ${stop.label},
              ${pin.latitude}, ${pin.longitude}, ${normalizeStopName(stop.name)}
            )
            ON CONFLICT (id) DO NOTHING
            RETURNING id
          `;
        },
      ),
    );
    summary.operators = await tally(
      catalog.operators.map(
        (operator) => () => tx`
          INSERT INTO operators (id, name, label)
          VALUES (${operator.id}, ${operator.name}, ${operator.label})
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `,
      ),
    );
    summary.trips = await tally([
      ...catalog.trips.map(
        (trip) => () => tx`
          INSERT INTO trips (
            id, label, day_offset, service_date, from_stop_id, to_stop_id,
            departs_at, arrives_at, price_ron, operator_id, operator_name,
            seats_left, location_url
          ) VALUES (
            ${trip.id}, ${SAMPLE_LABEL}, ${trip.dayOffset}, ${null},
            ${trip.fromStopId}, ${trip.toStopId}, ${trip.departsAt}, ${trip.arrivesAt},
            ${trip.priceRon}, ${trip.operatorId}, ${null}, ${trip.seatsLeft}, ${null}
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `,
      ),
      ...operatorTrips.map(
        (trip) => () => tx`
          INSERT INTO trips (
            id, label, day_offset, service_date, from_stop_id, to_stop_id,
            departs_at, arrives_at, price_ron, operator_id, operator_name,
            seats_left, location_url
          ) VALUES (
            ${trip.id}, ${OPERATOR_LABEL}, ${null}, ${trip.date},
            ${trip.fromStopId}, ${trip.toStopId}, ${trip.departsAt}, ${trip.arrivesAt},
            ${trip.priceRon}, ${null}, ${trip.operatorName}, ${trip.seatsLeft},
            ${trip.locationUrl}
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `,
      ),
    ]);
    summary.boardings = await tally(
      boardings.map(
        (boarding) => () => tx`
          INSERT INTO boardings (
            id, trip_id, trip_date, name, name_key, stop_id, source, reported_at
          ) VALUES (
            ${boarding.id}, ${boarding.tripId}, ${boarding.date}, ${boarding.name},
            ${boardingNameKey(boarding.name)}, ${boarding.stopId}, ${boarding.source},
            ${boarding.reportedAt}
          )
          ON CONFLICT DO NOTHING
          RETURNING id
        `,
      ),
    );
    summary.payments = await tally(
      payments.map(
        (payment) => () => tx`
          INSERT INTO payments (
            id, label, subject, subject_id, trip_id, trip_date, amount_ron, headcount,
            status, paid_at, cancelled_at, stripe_session_id
          ) VALUES (
            ${payment.id}, ${payment.label}, ${payment.subject}, ${payment.subjectId},
            ${payment.tripId}, ${payment.date}, ${payment.amountRon}, ${payment.headcount},
            ${payment.status}, ${payment.paidAt}, ${payment.cancelledAt}, ${payment.stripeSessionId}
          )
          ON CONFLICT DO NOTHING
          RETURNING id
        `,
      ),
    );
    summary.positions = await tally(
      positions.map(
        (position) => () => tx`
          INSERT INTO positions (trip_id, latitude, longitude, recorded_at)
          VALUES (
            ${position.tripId}, ${position.latitude}, ${position.longitude}, ${position.recordedAt}
          )
          ON CONFLICT (trip_id) DO NOTHING
          RETURNING trip_id
        `,
      ),
    );
    summary.locations = await tally(
      locations.map(
        (location) => () => tx`
          INSERT INTO locations (trip_id, url)
          VALUES (${location.tripId}, ${location.url})
          ON CONFLICT (trip_id) DO NOTHING
          RETURNING trip_id
        `,
      ),
    );
    summary.ocasii = await tally(
      ocasii.map(
        (request) => () => tx`
          INSERT INTO ocasii (
            id, name, headcount, note, latitude, longitude, pin_source, status,
            accepted_trip_id, ignored_trip_ids, created_at
          ) VALUES (
            ${request.id}, ${request.name}, ${request.headcount}, ${request.note},
            ${request.latitude}, ${request.longitude}, ${request.pinSource}, ${request.status},
            ${request.acceptedTripId}, ${tx.json(request.ignoredTripIds)}, ${request.createdAt}
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `,
      ),
    );
    summary["operator-status"] = await tally(
      statuses.map(
        (status) => () => tx`
          INSERT INTO operator_statuses (id, trip_id, trip_date, code, source, updated_at)
          VALUES (
            ${naturalId(["operator-status", status.tripId, status.date, status.code, status.source, status.updatedAt])},
            ${status.tripId}, ${status.date}, ${status.code}, ${status.source}, ${status.updatedAt}
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `,
      ),
    );
    summary["run-state"] = await tally(
      runs.map(
        (run) => () => tx`
          INSERT INTO run_states (id, trip_id, trip_date, code, source, updated_at)
          VALUES (
            ${naturalId(["run-state", run.tripId, run.date, run.code, run.source, run.updatedAt])},
            ${run.tripId}, ${run.date}, ${run.code}, ${run.source}, ${run.updatedAt}
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `,
      ),
    );
    summary["delay-reports"] = await tally(
      reports.map(
        (report) => () => tx`
          INSERT INTO delay_reports (id, trip_id, trip_date, choice, source, reported_at)
          VALUES (
            ${report.id}, ${report.tripId}, ${report.date}, ${report.choice},
            ${report.source}, ${report.reportedAt}
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `,
      ),
    );
    return summary;
  });

  console.log("Imported JSON into Postgres. Existing ids were left in place.");
  for (const [table, count] of Object.entries(counts)) {
    console.log(`${table}: ${count}`);
  }
}

function naturalId(parts: readonly string[]): string {
  return createHash("sha256").update(parts.join("\u001f")).digest("hex");
}

function lastPositionPerTrip<T extends { tripId: string }>(positions: readonly T[]): T[] {
  const byTrip = new Map<string, T>();
  for (const position of positions) {
    byTrip.set(position.tripId, position);
  }
  return [...byTrip.values()];
}

async function tally(steps: Array<() => Promise<{ length: number }>>): Promise<string> {
  let inserted = 0;
  for (const step of steps) {
    const rows = await step();
    if (rows.length > 0) {
      inserted += 1;
    }
  }
  const skipped = steps.length - inserted;
  return `${inserted} inserted, ${skipped} already present`;
}

async function readText(name: string): Promise<string> {
  return readFile(path.join(dataDir, name), "utf8");
}

async function readJson(name: string): Promise<unknown> {
  return JSON.parse(await readText(name)) as unknown;
}

function recordField(value: unknown, key: string): unknown {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return (value as Record<string, unknown>)[key];
  }
  return undefined;
}

main()
  .catch((error: unknown) => {
    console.error(sanitizeDbError(error).message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });

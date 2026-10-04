import { cache } from "react";
import { endpointStopId, isCatalogStopId } from "@/lib/catalog-shared";
import { query } from "@/lib/db";
import { isIsoDate } from "@/lib/format";
import { isCityId, placeById, PLACES } from "@/lib/places";
import { normalizeStopName } from "@/lib/stop-name";
import type { PickerChoice } from "@/lib/picker-choice";
import type { SearchEnd } from "@/lib/trip-match";

export type { PickerChoice, SearchEnd };

export type SearchErrorCode =
  | "missing"
  | "outside-corridor"
  | "same-city"
  | "bad-date";

export type ParsedSearch =
  | { ok: true; from: SearchEnd; to: SearchEnd; date: string }
  | {
      ok: false;
      code: SearchErrorCode;
      from: string;
      to: string;
      date: string;
    };

export function readParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

export async function parseSearch(input: {
  from: string;
  to: string;
  date: string;
}): Promise<ParsedSearch> {
  const from = input.from.trim();
  const to = input.to.trim();
  const date = input.date.trim();

  if (!from || !to || !date) {
    return { ok: false, code: "missing", from, to, date };
  }
  const fromEnd = await resolveSearchEnd(from);
  const toEnd = await resolveSearchEnd(to);
  if (!fromEnd || !toEnd) {
    return { ok: false, code: "outside-corridor", from, to, date };
  }
  if (fromEnd.cityId === toEnd.cityId) {
    return { ok: false, code: "same-city", from, to, date };
  }
  if (!isIsoDate(date)) {
    return { ok: false, code: "bad-date", from, to, date };
  }
  return { ok: true, from: fromEnd, to: toEnd, date };
}

export async function resolveSearchEnd(raw: string): Promise<SearchEnd | null> {
  const text = raw.trim();
  if (!text) {
    return null;
  }
  const choices = await listPickerChoices();
  if (isCityId(text)) {
    return endFrom(choices.find((choice) => choice.kind === "city" && choice.cityId === text));
  }
  if (text === "bucharest-militari" || text === "ploiesti-gara-de-sud") {
    return endFrom(choices.find((choice) => choice.stopId === text));
  }
  if (text.startsWith("place-")) {
    const cityId = text.slice("place-".length);
    if (isCityId(cityId) && endpointStopId(cityId) === text) {
      return endFrom(choices.find((choice) => choice.kind === "city" && choice.cityId === cityId));
    }
  }
  const byToken = choices.filter((choice) => choice.tokens.includes(text) || choice.stopId === text);
  if (byToken.length === 1) {
    return endFrom(byToken[0]);
  }
  const folded = normalizeStopName(text);
  const byFold = choices.filter(
    (choice) =>
      normalizeStopName(choice.label) === folded ||
      choice.tokens.some((token) => normalizeStopName(token) === folded),
  );
  if (byFold.length === 1) {
    return endFrom(byFold[0]);
  }
  const cities = byFold.filter((choice) => choice.kind === "city");
  if (cities.length === 1) {
    return endFrom(cities[0]);
  }
  return null;
}

/** Places, the two named catalog stations, and stops on approved driver routes. */
export const listPickerChoices = cache(async (): Promise<PickerChoice[]> => {
  const choices: PickerChoice[] = PLACES.map((place) => ({
    label: place.name,
    tokens: [place.id, place.slug, place.name],
    kind: "city" as const,
    cityId: place.id,
    stopId: null,
  }));
  choices.push({
    label: "București Militari",
    tokens: ["bucharest-militari", "București Militari"],
    kind: "stop",
    cityId: "bucharest",
    stopId: "bucharest-militari",
  });
  choices.push({
    label: "Ploiești Gara de Sud",
    tokens: ["ploiesti-gara-de-sud", "Ploiești Gara de Sud"],
    kind: "stop",
    cityId: "ploiesti",
    stopId: "ploiesti-gara-de-sud",
  });
  try {
    const rows = await query(
      (sql) => sql<{ id: string; name: string; city_id: string }[]>`
        SELECT DISTINCT s.id, s.name, s.city_id
        FROM stops s
        WHERE (
          (s.review_status IS NULL OR s.review_status = 'approved')
          AND (
            EXISTS (
              SELECT 1
              FROM driver_route_stops rs
              JOIN driver_routes r ON r.id = rs.route_id AND r.status = 'approved'
              WHERE rs.stop_id = s.id
            )
            OR EXISTS (
              SELECT 1
              FROM driver_departure_stops ds
              JOIN driver_departures dep ON dep.id = ds.departure_id
              JOIN driver_routes r ON r.id = dep.route_id AND r.status = 'approved'
              WHERE ds.stop_id = s.id
            )
          )
        )
        OR (
          s.review_status = 'pending'
          AND s.created_by_driver_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM driver_departure_stops ds
            JOIN driver_departures dep ON dep.id = ds.departure_id
            JOIN driver_routes r ON r.id = dep.route_id
              AND r.status = 'approved'
              AND r.driver_id = s.created_by_driver_id
            WHERE ds.stop_id = s.id
          )
        )
        ORDER BY s.name
      `,
    );
    for (const row of rows) {
      if (!isCityId(row.city_id) || isCatalogStopId(row.id) || endpointStopId(row.city_id) === row.id) {
        continue;
      }
      const place = placeById(row.city_id);
      if (!place) {
        continue;
      }
      const label = `${row.name} · ${place.name}`;
      if (choices.some((choice) => normalizeStopName(choice.label) === normalizeStopName(label))) {
        continue;
      }
      choices.push({
        label,
        tokens: [row.id, row.name, label],
        kind: "stop",
        cityId: place.id,
        stopId: row.id,
      });
    }
  } catch {
    console.error("[search] stop choices failed");
  }
  choices.sort((left, right) => left.label.localeCompare(right.label, "ro"));
  return choices;
});

function endFrom(choice: PickerChoice | undefined): SearchEnd | null {
  if (!choice) {
    return null;
  }
  if (choice.kind === "stop" && choice.stopId) {
    return { kind: "stop", cityId: choice.cityId, stopId: choice.stopId, label: choice.label };
  }
  return { kind: "city", cityId: choice.cityId, stopId: null, label: choice.label };
}

import { cache } from "react";
import { endpointStopId, isCatalogStopId } from "@/lib/catalog-shared";
import { query } from "@/lib/db";
import { isIsoDate } from "@/lib/format";
import {
  isLocalityId,
  localityById,
  resolveLocalityText,
  type Locality,
  type LocalityOption,
} from "@/lib/localities";
import { isCityId, placeById, PLACES } from "@/lib/places";
import { normalizeStopName } from "@/lib/stop-name";
import type { PickerChoice } from "@/lib/picker-choice";
import type { SearchEnd } from "@/lib/trip-match";

export type { PickerChoice, SearchEnd, LocalityOption };

export type SearchErrorCode =
  | "missing"
  | "outside-corridor"
  | "same-city"
  | "bad-date"
  | "ambiguous";

export type ParsedSearch =
  | { ok: true; from: SearchEnd; to: SearchEnd; date: string }
  | {
      ok: false;
      code: SearchErrorCode;
      from: string;
      to: string;
      date: string;
      /** Set when a typed name matches more than one locality. */
      choiceField?: "from" | "to";
      choices?: LocalityOption[];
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
  fromId?: string;
  toId?: string;
}): Promise<ParsedSearch> {
  const from = preferLocalityId(input.fromId, input.from);
  const to = preferLocalityId(input.toId, input.to);
  const date = input.date.trim();

  if (!from || !to || !date) {
    return { ok: false, code: "missing", from, to, date };
  }
  const fromHit = await resolveEnd(from);
  if (fromHit.status === "many") {
    return { ok: false, code: "ambiguous", from, to, date, choiceField: "from", choices: fromHit.options };
  }
  const toHit = await resolveEnd(to);
  if (toHit.status === "many") {
    return { ok: false, code: "ambiguous", from, to, date, choiceField: "to", choices: toHit.options };
  }
  if (fromHit.status !== "one" || toHit.status !== "one") {
    return { ok: false, code: "outside-corridor", from, to, date };
  }
  if (fromHit.end.cityId === toHit.end.cityId) {
    return { ok: false, code: "same-city", from, to, date };
  }
  if (!isIsoDate(date)) {
    return { ok: false, code: "bad-date", from, to, date };
  }
  return { ok: true, from: fromHit.end, to: toHit.end, date };
}

export async function resolveSearchEnd(raw: string): Promise<SearchEnd | null> {
  const hit = await resolveEnd(raw);
  return hit.status === "one" ? hit.end : null;
}

/** The label a search field should show for a query value. */
export function searchFieldValue(raw: string, choices: readonly PickerChoice[]): string {
  const text = raw.trim();
  if (!text) {
    return "";
  }
  const locality = isLocalityId(text) ? localityById(text) : undefined;
  if (locality) {
    return locality.label;
  }
  const folded = normalizeStopName(text);
  const match = choices.find(
    (choice) =>
      normalizeStopName(choice.label) === folded ||
      choice.tokens.some((token) => token === text || normalizeStopName(token) === folded),
  );
  return match?.label ?? text;
}

/** Hidden token for a locality already chosen. Empty when the text is a place or a station. */
export function localityToken(raw: string): string {
  const text = raw.trim();
  if (isLocalityId(text) && localityById(text)) {
    return text;
  }
  const hit = resolveLocalityText(text);
  if (hit.status !== "one") {
    return "";
  }
  if (normalizeStopName(hit.locality.label) !== normalizeStopName(text) && !text.includes(",")) {
    return "";
  }
  return hit.locality.id;
}

type EndHit =
  | { status: "one"; end: SearchEnd }
  | { status: "many"; options: LocalityOption[] }
  | { status: "none" };

async function resolveEnd(raw: string): Promise<EndHit> {
  const text = raw.trim();
  if (!text) {
    return { status: "none" };
  }
  if (isLocalityId(text)) {
    const locality = localityById(text);
    return locality ? { status: "one", end: endFromLocality(locality) } : { status: "none" };
  }
  const labeled = resolveLocalityText(text);
  if (text.includes(",") && labeled.status === "one") {
    return { status: "one", end: endFromLocality(labeled.locality) };
  }
  if (text.includes(",") && labeled.status === "many") {
    return { status: "many", options: labeled.options };
  }
  const existing = await existingEnd(text);
  if (existing) {
    return { status: "one", end: existing };
  }
  if (labeled.status === "one") {
    return { status: "one", end: endFromLocality(labeled.locality) };
  }
  if (labeled.status === "many") {
    return { status: "many", options: labeled.options };
  }
  return { status: "none" };
}

async function existingEnd(text: string): Promise<SearchEnd | null> {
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

function preferLocalityId(id: string | undefined, text: string): string {
  const token = (id ?? "").trim();
  if (isLocalityId(token) && localityById(token)) {
    return token;
  }
  return text.trim();
}

function endFromLocality(locality: Locality): SearchEnd {
  return {
    kind: "locality",
    cityId: locality.id,
    stopId: null,
    label: locality.label,
    localityId: locality.id,
    latitude: locality.latitude,
    longitude: locality.longitude,
  };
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

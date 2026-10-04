/**
 * Romanian localities for rider search.
 * Localități © OpenStreetMap contributors (ODbL).
 * seed/ro-localities.json is a one-off export (place=city|town|village).
 * Loaded once per server process. Rider pages do not call OSM for this list.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLACES } from "@/lib/places";
import { normalizeStopName } from "@/lib/stop-name";

export const LOCALITY_CREDIT = "Localități © OpenStreetMap contributors";

const LOCALITY_ID = /^loc-\d+$/;
const PASS_NEAR_METERS = 2_000;

export type LocalityKind = "c" | "t" | "v";

export type Locality = {
  id: string;
  name: string;
  county: string;
  latitude: number;
  longitude: number;
  kind: LocalityKind;
  /** Folded name, for prefix search. */
  folded: string;
  /** Shown to riders. Shared names include the county. */
  label: string;
};

export type LocalityOption = {
  id: string;
  label: string;
};

type LocalityIndex = {
  all: Locality[];
  byId: Map<string, Locality>;
  byLabel: Map<string, Locality>;
  byName: Map<string, Locality[]>;
};

type Draft = {
  id: string;
  name: string;
  county: string;
  latitude: number;
  longitude: number;
  kind: LocalityKind;
  siruta: string;
  folded: string;
};

const RESERVED_NAMES = new Set([
  ...PLACES.map((place) => normalizeStopName(place.name)),
  normalizeStopName("București Militari"),
  normalizeStopName("Ploiești Gara de Sud"),
]);

function localityState(): LocalityIndex {
  const scope = globalThis as typeof globalThis & { __drumBunLocalities?: LocalityIndex };
  if (!scope.__drumBunLocalities) {
    scope.__drumBunLocalities = buildIndex();
  }
  return scope.__drumBunLocalities;
}

function buildIndex(): LocalityIndex {
  const file = readFileSync(join(process.cwd(), "seed", "ro-localities.json"), "utf8");
  const parsed: unknown = JSON.parse(file);
  const drafts = readDrafts(parsed);
  const byName = new Map<string, Draft[]>();
  for (const draft of drafts) {
    const list = byName.get(draft.folded) ?? [];
    list.push(draft);
    byName.set(draft.folded, list);
  }
  const all: Locality[] = [];
  const byId = new Map<string, Locality>();
  const byLabel = new Map<string, Locality>();
  const named = new Map<string, Locality[]>();
  for (const draft of drafts) {
    const locality = finish(draft, byName.get(draft.folded) ?? [draft]);
    all.push(locality);
    byId.set(locality.id, locality);
    byLabel.set(normalizeStopName(locality.label), locality);
    const group = named.get(locality.folded) ?? [];
    group.push(locality);
    named.set(locality.folded, group);
  }
  return { all, byId, byLabel, byName: named };
}

function readDrafts(parsed: unknown): Draft[] {
  if (!parsed || typeof parsed !== "object" || !("rows" in parsed) || !Array.isArray(parsed.rows)) {
    return [];
  }
  const drafts: Draft[] = [];
  const seen = new Set<string>();
  for (const row of parsed.rows) {
    const draft = readRow(row);
    if (!draft || seen.has(draft.id)) {
      continue;
    }
    seen.add(draft.id);
    drafts.push(draft);
  }
  return drafts;
}

function readRow(row: unknown): Draft | null {
  if (!Array.isArray(row) || row.length < 6) {
    return null;
  }
  const [osmNodeId, name, county, latitude, longitude, kind, siruta] = row;
  if (typeof osmNodeId !== "number" || !Number.isInteger(osmNodeId) || osmNodeId <= 0) {
    return null;
  }
  if (typeof name !== "string" || typeof county !== "string") {
    return null;
  }
  if (typeof latitude !== "number" || typeof longitude !== "number") {
    return null;
  }
  if (kind !== "c" && kind !== "t" && kind !== "v") {
    return null;
  }
  const cleanName = name.trim().replace(/\s+/g, " ");
  const cleanCounty = county.trim().replace(/\s+/g, " ");
  const folded = normalizeStopName(cleanName);
  if (!folded || !cleanCounty) {
    return null;
  }
  return {
    id: `loc-${osmNodeId}`,
    name: cleanName,
    county: cleanCounty,
    latitude,
    longitude,
    kind,
    siruta: typeof siruta === "string" ? siruta.trim() : "",
    folded,
  };
}

function finish(draft: Draft, sameName: readonly Draft[]): Locality {
  const label = labelFor(draft, sameName);
  return {
    id: draft.id,
    name: draft.name,
    county: draft.county,
    latitude: draft.latitude,
    longitude: draft.longitude,
    kind: draft.kind,
    folded: draft.folded,
    label,
  };
}

function labelFor(draft: Draft, sameName: readonly Draft[]): string {
  const uniqueName = sameName.length === 1 && !RESERVED_NAMES.has(draft.folded);
  if (uniqueName) {
    return draft.name;
  }
  const sameCounty = sameName.filter((item) => normalizeStopName(item.county) === normalizeStopName(draft.county));
  const base = `${draft.name}, ${draft.county}`;
  if (sameCounty.length === 1) {
    return base;
  }
  if (draft.siruta) {
    return `${base} · ${draft.siruta}`;
  }
  return `${base} · ${draft.id}`;
}

export function localityById(id: string): Locality | undefined {
  return localityState().byId.get(id);
}

export function allLocalities(): readonly Locality[] {
  return localityState().all;
}

/** Localities whose center is within `meters` of the point. Bounding box first. */
export function localitiesWithin(
  latitude: number,
  longitude: number,
  meters: number,
): Locality[] {
  const latPad = meters / 111_320;
  const lngPad = meters / (111_320 * Math.max(0.2, Math.cos((latitude * Math.PI) / 180)));
  const found: Locality[] = [];
  for (const locality of localityState().all) {
    if (Math.abs(locality.latitude - latitude) > latPad || Math.abs(locality.longitude - longitude) > lngPad) {
      continue;
    }
    const distance = roughMeters(latitude, longitude, locality.latitude, locality.longitude);
    if (distance <= meters) {
      found.push(locality);
    }
  }
  return found;
}

export function isLocalityId(value: string): boolean {
  return LOCALITY_ID.test(value);
}

/**
 * Prefix matches first, then word-prefix. Cities and towns before villages.
 * At most `limit` rows. The query must be at least 2 folded characters.
 */
export function suggestLocalities(query: string, limit = 10): Locality[] {
  const folded = normalizeStopName(query);
  if (folded.length < 2 || limit < 1) {
    return [];
  }
  const prefix: Locality[] = [];
  const words: Locality[] = [];
  for (const locality of localityState().all) {
    if (locality.folded.startsWith(folded)) {
      prefix.push(locality);
      continue;
    }
    if (locality.folded.split(" ").some((word) => word.startsWith(folded))) {
      words.push(locality);
    }
  }
  prefix.sort(byRank);
  words.sort(byRank);
  const out: Locality[] = [];
  for (const locality of prefix) {
    if (out.length >= limit) {
      break;
    }
    out.push(locality);
  }
  for (const locality of words) {
    if (out.length >= limit) {
      break;
    }
    out.push(locality);
  }
  return out;
}

export type LocalityHit =
  | { status: "one"; locality: Locality }
  | { status: "many"; options: LocalityOption[] }
  | { status: "none" };

/** Resolve a typed name, a "Name, County" label, or a loc- id. Does not look at places. */
export function resolveLocalityText(raw: string): LocalityHit {
  const text = raw.trim();
  if (!text) {
    return { status: "none" };
  }
  const index = localityState();
  if (isLocalityId(text)) {
    const locality = index.byId.get(text);
    return locality ? { status: "one", locality } : { status: "none" };
  }
  const labeled = index.byLabel.get(normalizeStopName(text));
  if (labeled) {
    return { status: "one", locality: labeled };
  }
  const comma = text.lastIndexOf(",");
  if (comma > 0) {
    const name = normalizeStopName(text.slice(0, comma));
    const county = normalizeStopName((text.slice(comma + 1).split("·")[0] ?? "").trim());
    const matches = (index.byName.get(name) ?? []).filter(
      (locality) => normalizeStopName(locality.county) === county,
    );
    if (matches.length === 1 && matches[0]) {
      return { status: "one", locality: matches[0] };
    }
    if (matches.length > 1) {
      return { status: "many", options: optionsFrom(matches) };
    }
  }
  const named = index.byName.get(normalizeStopName(text)) ?? [];
  if (named.length === 1 && named[0]) {
    return { status: "one", locality: named[0] };
  }
  if (named.length > 1) {
    return { status: "many", options: optionsFrom(named) };
  }
  return { status: "none" };
}

function optionsFrom(localities: readonly Locality[]): LocalityOption[] {
  return [...localities]
    .sort(byRank)
    .slice(0, 12)
    .map((locality) => ({ id: locality.id, label: locality.label }));
}

function byRank(left: Locality, right: Locality): number {
  const kind = kindRank(left.kind) - kindRank(right.kind);
  if (kind !== 0) {
    return kind;
  }
  const name = left.name.localeCompare(right.name, "ro");
  if (name !== 0) {
    return name;
  }
  return left.county.localeCompare(right.county, "ro");
}

function kindRank(kind: LocalityKind): number {
  if (kind === "c") {
    return 0;
  }
  if (kind === "t") {
    return 1;
  }
  return 2;
}

function roughMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const mean = ((lat1 + lat2) / 2) * (Math.PI / 180);
  const dx = (lng2 - lng1) * Math.cos(mean) * 111_320;
  const dy = (lat2 - lat1) * 111_320;
  return Math.hypot(dx, dy);
}

export function localityNearLabel(meters: number): string {
  const tenths = Math.round(meters / 100) / 10;
  const text = tenths.toFixed(1).replace(".", ",");
  return `~${text} km`;
}

export const LOCALITY_PASS_METERS = PASS_NEAR_METERS;

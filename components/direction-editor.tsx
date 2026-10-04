"use client";

import { useEffect, useState } from "react";
import { previewCorridorStop, previewPickupPoint, previewSegmentFares, searchCorridorStops } from "@/app/devino-sofer/actions";
import { SegmentFareFields } from "@/components/segment-fare-fields";
import { loadDepartureRoads, loadDepartureStations } from "@/lib/osm-client";
import { PlaceField } from "@/components/place-field";
import { ReviewMark } from "@/components/review-mark";
import { StopPinMap } from "@/components/stop-pin-map";
import { isCityId, type CityId } from "@/lib/corridor";
import { MAX_DEPARTURES, MAX_STOPS, WEEKDAYS, type DirectionDraft, type FareOverrideDraft, type RouteDraft } from "@/lib/onboarding";
import { parseFareOverride } from "@/lib/segment-fare-math";
import type { PickerChoice } from "@/lib/picker-choice";
import { boundsAround, distanceMeters, openStreetMapEmbedBounds, ROMANIA_MAP_BOUNDS, roundCoordinate } from "@/lib/phone-position";
import { cityName, placeById, PLACES } from "@/lib/places";
import type { RoadChoice, RoadPlace, StationChoice } from "@/lib/osm";
import { SAME_STOP_METERS, normalizeStopName } from "@/lib/stop-name";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const PLACE_CHOICES: readonly PickerChoice[] = PLACES.map((place) => ({
  label: place.name,
  tokens: [place.id, place.slug, place.name],
  kind: "city",
  cityId: place.id,
  stopId: null,
}));

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";
const primaryClassName =
  "mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep disabled:opacity-60";
const quietClassName =
  "mt-3 h-12 w-full rounded-xl border border-line bg-paper text-base font-semibold text-ink hover:bg-card disabled:opacity-60";

export type EditorStop = {
  key: string;
  id: string | null;
  name: string;
  latitude: number | null;
  longitude: number | null;
  role: "start" | "end" | "place" | "manual";
  /** Pending pickup of this driver. Other drivers never receive the flag. */
  pending?: boolean;
};

type StopHit = {
  id: string;
  name: string;
  pending: boolean;
  latitude: number | null;
  longitude: number | null;
};

export type EditorDeparture = {
  key: string;
  startCity: CityId | null;
  endCity: CityId | null;
  stops: EditorStop[];
  weekdays: number[];
  departsAt: string;
  priceRon: string;
  roadId: string | null;
  fareText: Record<string, string>;
};

export type EditorDirection = {
  departures: EditorDeparture[];
};

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `stop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyDeparture(): EditorDeparture {
  return {
    key: newKey(),
    startCity: null,
    endCity: null,
    stops: [],
    weekdays: [],
    departsAt: "",
    priceRon: "",
    roadId: null,
    fareText: {},
  };
}

export function emptyDirection(): EditorDirection {
  return { departures: [emptyDeparture()] };
}

export function readDirection(value: unknown): EditorDirection | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as { departures?: unknown };
  if (Array.isArray(record.departures)) {
    const departures = record.departures
      .map(readDeparture)
      .filter((departure): departure is EditorDeparture => departure !== null)
      .slice(0, MAX_DEPARTURES);
    return departures.length > 0 ? { departures } : null;
  }
  const single = readDeparture(value);
  return single ? { departures: [single] } : null;
}

export function directionPayload(
  direction: EditorDirection,
): { ok: true; value: DirectionDraft } | { ok: false; error: string } {
  if (direction.departures.length < 1 || direction.departures.length > MAX_DEPARTURES) {
    return { ok: false, error: "Adaugă cel puțin o plecare." };
  }
  const departures: RouteDraft[] = [];
  for (let index = 0; index < direction.departures.length; index += 1) {
    const departure = direction.departures[index];
    if (!departure) {
      return { ok: false, error: "Adaugă cel puțin o plecare." };
    }
    const parsed = toPayload(departure);
    if (!parsed.ok) {
      return { ok: false, error: `Plecarea ${index + 1}: ${parsed.error}` };
    }
    departures.push(parsed.value);
  }
  return { ok: true, value: { departures } };
}

export function reversedDirection(direction: EditorDirection): EditorDirection {
  return {
    departures: direction.departures.map((departure) => ({
      key: newKey(),
      startCity: departure.endCity,
      endCity: departure.startCity,
      stops: [...departure.stops].reverse().map((stop) => ({
        ...stop,
        key: newKey(),
        role: stop.role === "start" ? "end" : stop.role === "end" ? "start" : stop.role,
      })),
      weekdays: [...departure.weekdays],
      departsAt: "",
      priceRon: departure.priceRon,
      roadId: null,
      fareText: {},
    })),
  };
}

function readDeparture(value: unknown): EditorDeparture | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const route = value as Partial<EditorDeparture>;
  if (!Array.isArray(route.stops) || !Array.isArray(route.weekdays)) {
    return null;
  }
  const stops = route.stops.map(readStop).filter((stop): stop is EditorStop => stop !== null);
  const weekdays = route.weekdays.filter(
    (day): day is number => typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 7,
  );
  const startCity = typeof route.startCity === "string" && isCityId(route.startCity) ? route.startCity : null;
  const endCity = typeof route.endCity === "string" && isCityId(route.endCity) ? route.endCity : null;
  return {
    key: typeof route.key === "string" ? route.key : newKey(),
    startCity,
    endCity,
    stops: stops.slice(0, MAX_STOPS),
    weekdays: [...new Set(weekdays)],
    departsAt: typeof route.departsAt === "string" ? route.departsAt.slice(0, 5) : "",
    priceRon: typeof route.priceRon === "string" ? route.priceRon : "",
    roadId: typeof route.roadId === "string" ? route.roadId : null,
    fareText: readFareText(route.fareText),
  };
}

function readStop(value: unknown): EditorStop | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const stop = value as Partial<EditorStop>;
  if (typeof stop.name !== "string" || stop.name.trim().length < 2) {
    return null;
  }
  const role = stop.role === "start" || stop.role === "end" || stop.role === "place" ? stop.role : "manual";
  return {
    key: typeof stop.key === "string" ? stop.key : newKey(),
    id: typeof stop.id === "string" ? stop.id : null,
    name: stop.name,
    latitude: typeof stop.latitude === "number" ? stop.latitude : null,
    longitude: typeof stop.longitude === "number" ? stop.longitude : null,
    role,
    pending: stop.pending === true,
  };
}

function toPayload(route: EditorDeparture): { ok: true; value: RouteDraft } | { ok: false; error: string } {
  if (route.stops.length < 2) {
    return { ok: false, error: "Adaugă cel puțin două opriri, în ordine." };
  }
  if (route.weekdays.length < 1) {
    return { ok: false, error: "Alege cel puțin o zi." };
  }
  if (!TIME_PATTERN.test(route.departsAt)) {
    return { ok: false, error: "Ora de plecare nu este validă." };
  }
  const priceRon = Number(route.priceRon.trim());
  if (!Number.isInteger(priceRon) || priceRon < 1 || priceRon > 999) {
    return { ok: false, error: "Prețul trebuie să fie un număr întreg de RON." };
  }
  const fares = fareOverridesFor(route, priceRon);
  if (!fares.ok) {
    return fares;
  }
  const seen = new Set<string>();
  const stops: RouteDraft["stops"] = [];
  for (const stop of route.stops) {
    if (stop.id) {
      if (seen.has(stop.id)) {
        return { ok: false, error: "Oprirea apare de două ori pe rută." };
      }
      seen.add(stop.id);
      stops.push({ kind: "existing", id: stop.id });
      continue;
    }
    if (stop.latitude === null || stop.longitude === null) {
      return { ok: false, error: "Alege locul opririi pe hartă." };
    }
    stops.push({
      kind: "new",
      name: stop.name,
      latitude: stop.latitude,
      longitude: stop.longitude,
      // Only the pin button creates a manual stop without an id. Villages and stations stay catalog stops.
      ...(stop.role === "manual" ? { pickup: true } : {}),
    });
  }
  return {
    ok: true,
    value: { stops, weekdays: route.weekdays, departsAt: route.departsAt, priceRon, fareOverrides: fares.overrides },
  };
}

function fareOverridesFor(
  route: EditorDeparture,
  priceRon: number,
): { ok: true; overrides: FareOverrideDraft[] } | { ok: false; error: string } {
  const last = route.stops.length - 1;
  const overrides: FareOverrideDraft[] = [];
  for (let fromIndex = 0; fromIndex < last; fromIndex += 1) {
    for (let toIndex = fromIndex + 1; toIndex < route.stops.length; toIndex += 1) {
      if (fromIndex === 0 && toIndex === last) {
        continue;
      }
      const from = route.stops[fromIndex];
      const to = route.stops[toIndex];
      if (!from || !to) {
        continue;
      }
      const parsed = parseFareOverride(route.fareText[`${from.key}|${to.key}`] ?? "", priceRon);
      if (!parsed.ok) {
        return parsed;
      }
      if (parsed.priceRon !== null) {
        overrides.push({ fromIndex, toIndex, priceRon: parsed.priceRon });
      }
    }
  }
  return { ok: true, overrides };
}

function readFareText(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const text: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string" && key.length <= 180) {
      text[key] = item;
    }
  }
  return text;
}

function nearPlace(
  stop: { latitude: number | null; longitude: number | null },
  place: { latitude: number; longitude: number },
): boolean {
  if (stop.latitude === null || stop.longitude === null) {
    return false;
  }
  return (
    distanceMeters(
      { latitude: stop.latitude, longitude: stop.longitude },
      { latitude: place.latitude, longitude: place.longitude },
    ) <= SAME_STOP_METERS
  );
}

function matchingStop(
  stops: readonly EditorStop[],
  candidate: { id: string | null; name: string; latitude: number | null; longitude: number | null },
): EditorStop | null {
  const nameKey = normalizeStopName(candidate.name);
  for (const stop of stops) {
    if (candidate.id && stop.id === candidate.id) {
      return stop;
    }
    if (nameKey && normalizeStopName(stop.name) === nameKey) {
      return stop;
    }
    if (
      candidate.latitude !== null &&
      candidate.longitude !== null &&
      stop.latitude !== null &&
      stop.longitude !== null &&
      distanceMeters(
        { latitude: candidate.latitude, longitude: candidate.longitude },
        { latitude: stop.latitude, longitude: stop.longitude },
      ) <= SAME_STOP_METERS
    ) {
      return stop;
    }
  }
  return null;
}

function choiceClass(selected: boolean): string {
  return selected
    ? "min-h-14 w-full rounded-2xl bg-brand px-4 py-3 text-left text-base font-semibold text-white"
    : "min-h-14 w-full rounded-2xl border border-line bg-paper px-4 py-3 text-left text-base font-semibold text-ink";
}

function terminalRoadKey(stops: readonly EditorStop[]): string {
  const start = stops.find((stop) => stop.role === "start");
  const end = stops.find((stop) => stop.role === "end");
  if (
    !start ||
    !end ||
    start.latitude === null ||
    start.longitude === null ||
    end.latitude === null ||
    end.longitude === null
  ) {
    return "";
  }
  return `${start.latitude.toFixed(5)},${start.longitude.toFixed(5)},${end.latitude.toFixed(5)},${end.longitude.toFixed(5)}`;
}

export function DirectionEditor({
  idPrefix,
  direction,
  onChange,
  pending,
}: {
  idPrefix: string;
  direction: EditorDirection;
  onChange: (direction: EditorDirection) => void;
  pending: boolean;
}) {
  function replace(key: string, next: EditorDeparture) {
    onChange({
      departures: direction.departures.map((departure) => (departure.key === key ? next : departure)),
    });
  }

  return (
    <div>
      {direction.departures.map((departure, index) => (
        <DepartureCard
          key={departure.key}
          idPrefix={`${idPrefix}-${index + 1}`}
          index={index}
          departure={departure}
          pending={pending}
          canRemove={direction.departures.length > 1}
          onChange={(next) => replace(departure.key, next)}
          onRemove={() =>
            onChange({ departures: direction.departures.filter((item) => item.key !== departure.key) })
          }
        />
      ))}
      {direction.departures.length < MAX_DEPARTURES ? (
        <button
          type="button"
          onClick={() => onChange({ departures: [...direction.departures, emptyDeparture()] })}
          disabled={pending}
          className={quietClassName}
        >
          Adaugă o plecare
        </button>
      ) : null}
    </div>
  );
}

function DepartureCard({
  idPrefix,
  index,
  departure,
  pending,
  canRemove,
  onChange,
  onRemove,
}: {
  idPrefix: string;
  index: number;
  departure: EditorDeparture;
  pending: boolean;
  canRemove: boolean;
  onChange: (departure: EditorDeparture) => void;
  onRemove: () => void;
}) {
  const [startStations, setStartStations] = useState<StationChoice[]>([]);
  const [endStations, setEndStations] = useState<StationChoice[]>([]);
  const [startNotice, setStartNotice] = useState<string | null>(null);
  const [endNotice, setEndNotice] = useState<string | null>(null);
  const [startLoading, setStartLoading] = useState(false);
  const [endLoading, setEndLoading] = useState(false);
  const [roads, setRoads] = useState<RoadChoice[]>([]);
  const [roadNotice, setRoadNotice] = useState<string | null>(null);
  const [loadedRoadKey, setLoadedRoadKey] = useState("");
  const [chosenRoadId, setChosenRoadId] = useState<string | null>(departure.roadId);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<StopHit[]>([]);
  const [newName, setNewName] = useState("");
  const [pin, setPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [placed, setPlaced] = useState(false);
  const [adding, setAdding] = useState(false);
  const [savingStop, setSavingStop] = useState(false);
  const [locating, setLocating] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNote, setLocalNote] = useState<string | null>(null);

  const start = departure.stops.find((stop) => stop.role === "start") ?? null;
  const end = departure.stops.find((stop) => stop.role === "end") ?? null;
  const roadKey = terminalRoadKey(departure.stops);

  useEffect(() => {
    if (!departure.startCity) {
      return;
    }
    let cancelled = false;
    void loadDepartureStations(departure.startCity)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setStartLoading(false);
        if (!result.ok) {
          setStartStations([]);
          setStartNotice(result.error);
          return;
        }
        setStartStations(result.stations);
        setStartNotice(result.notice);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setStartLoading(false);
        setStartStations([]);
        setStartNotice("Nu am putut încărca stațiile. Poți adăuga oprirea după nume și pin.");
      });
    return () => {
      cancelled = true;
    };
  }, [departure.startCity]);

  useEffect(() => {
    if (!departure.endCity) {
      return;
    }
    let cancelled = false;
    void loadDepartureStations(departure.endCity)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setEndLoading(false);
        if (!result.ok) {
          setEndStations([]);
          setEndNotice(result.error);
          return;
        }
        setEndStations(result.stations);
        setEndNotice(result.notice);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setEndLoading(false);
        setEndStations([]);
        setEndNotice("Nu am putut încărca stațiile. Poți adăuga oprirea după nume și pin.");
      });
    return () => {
      cancelled = true;
    };
  }, [departure.endCity]);

  useEffect(() => {
    if (!roadKey) {
      return;
    }
    const [startLatitude, startLongitude, endLatitude, endLongitude] = roadKey.split(",").map(Number);
    if (
      startLatitude === undefined ||
      startLongitude === undefined ||
      endLatitude === undefined ||
      endLongitude === undefined
    ) {
      return;
    }
    let cancelled = false;
    void loadDepartureRoads({ startLatitude, startLongitude, endLatitude, endLongitude })
      .then((result) => {
        if (cancelled) {
          return;
        }
        setLoadedRoadKey(roadKey);
        if (!result.ok) {
          setRoads([]);
          setRoadNotice(result.error);
          return;
        }
        setRoads(result.roads);
        setRoadNotice(result.notice);
        setChosenRoadId((current) => {
          if (current && result.roads.some((road) => road.id === current)) {
            return current;
          }
          return result.roads[0]?.id ?? null;
        });
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setLoadedRoadKey(roadKey);
        setRoads([]);
        setRoadNotice("Nu am putut încărca drumurile. Poți adăuga opririle după nume și pin.");
      });
    return () => {
      cancelled = true;
    };
  }, [roadKey]);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 1) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchCorridorStops(text).then((rows) => {
        if (!cancelled) {
          setHits(rows);
        }
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  function chooseCity(role: "start" | "end", cityId: CityId) {
    if (role === "start") {
      if (departure.startCity === cityId) {
        return;
      }
      setStartLoading(true);
      setStartStations([]);
      setStartNotice(null);
      onChange({ ...departure, startCity: cityId });
      return;
    }
    if (departure.endCity === cityId) {
      return;
    }
    setEndLoading(true);
    setEndStations([]);
    setEndNotice(null);
    onChange({ ...departure, endCity: cityId });
  }

  function commitStops(stops: EditorStop[], note: string | null, extra: Partial<EditorDeparture> = {}) {
    if (stops.length > MAX_STOPS) {
      setLocalError(`Poți adăuga cel mult ${MAX_STOPS} opriri.`);
      setLocalNote(null);
      return;
    }
    onChange({ ...departure, ...extra, stops });
    setLocalError(null);
    setLocalNote(note);
  }

  function addTerminal(
    role: "start" | "end",
    stop: { id: string | null; name: string; latitude: number | null; longitude: number | null },
    note: string | null,
  ) {
    const previous = departure.stops.find((item) => item.role === role);
    const same =
      previous !== undefined &&
      ((stop.id !== null && previous.id === stop.id) || normalizeStopName(previous.name) === normalizeStopName(stop.name));
    const kept = departure.stops.filter((item) => item.role !== role && (same || item.role !== "place"));
    const nextStop: EditorStop = { ...stop, key: newKey(), role };
    if (matchingStop(kept, nextStop)) {
      setLocalError(`Oprirea este deja în rută: ${stop.name}.`);
      setLocalNote(null);
      return;
    }
    const startStop = role === "start" ? nextStop : kept.find((item) => item.role === "start");
    const endStop = role === "end" ? nextStop : kept.find((item) => item.role === "end");
    const middle = kept.filter((item) => item.role !== "start" && item.role !== "end");
    const stops = [startStop, ...middle, endStop].filter((item): item is EditorStop => item !== undefined);
    const nextRoadKey = terminalRoadKey(stops);
    const roadChanged = nextRoadKey !== roadKey;
    commitStops(stops, note, roadChanged ? { roadId: null } : {});
    if (roadChanged) {
      setChosenRoadId(null);
      setRoads([]);
      setRoadNotice(null);
    }
  }

  async function chooseStation(role: "start" | "end", station: StationChoice) {
    setLocalError(null);
    setLocalNote(null);
    if (station.stopId) {
      addTerminal(role, {
        id: station.stopId,
        name: station.name,
        latitude: station.latitude,
        longitude: station.longitude,
      }, null);
      return;
    }
    if (station.latitude === null || station.longitude === null) {
      setLocalError("Stația nu are un loc pe hartă. Adaug-o după nume și pin.");
      return;
    }
    const result = await previewCorridorStop({
      name: station.name,
      latitude: station.latitude,
      longitude: station.longitude,
    });
    if (!result.ok) {
      setLocalError(result.error);
      return;
    }
    if (result.stop.kind === "existing") {
      addTerminal(
        role,
        {
          id: result.stop.id,
          name: result.stop.name,
          latitude: station.latitude,
          longitude: station.longitude,
        },
        `Folosim oprirea existentă: ${result.stop.name}.`,
      );
      return;
    }
    addTerminal(role, {
      id: null,
      name: result.stop.name,
      latitude: result.stop.latitude,
      longitude: result.stop.longitude,
    }, null);
  }

  function orderedStops(middle: EditorStop[]): EditorStop[] {
    const startStop = departure.stops.find((item) => item.role === "start");
    const endStop = departure.stops.find((item) => item.role === "end");
    return [startStop, ...middle, endStop].filter((item): item is EditorStop => item !== undefined);
  }

  async function togglePlace(place: RoadPlace) {
    const existing = departure.stops.find(
      (stop) =>
        stop.role === "place" &&
        (normalizeStopName(stop.name) === normalizeStopName(place.name) || nearPlace(stop, place)),
    );
    if (existing) {
      const middle = departure.stops.filter(
        (stop) => stop.role !== "start" && stop.role !== "end" && stop.key !== existing.key,
      );
      commitStops(orderedStops(middle), null);
      return;
    }
    const result = await previewCorridorStop({
      name: place.name,
      latitude: place.latitude,
      longitude: place.longitude,
    });
    if (!result.ok) {
      setLocalError(result.error);
      setLocalNote(null);
      return;
    }
    const candidate =
      result.stop.kind === "existing"
        ? {
            id: result.stop.id,
            name: result.stop.name,
            latitude: place.latitude,
            longitude: place.longitude,
          }
        : {
            id: null,
            name: result.stop.name,
            latitude: result.stop.latitude,
            longitude: result.stop.longitude,
          };
    const middle = departure.stops.filter((stop) => stop.role !== "start" && stop.role !== "end");
    if (matchingStop(departure.stops, candidate)) {
      setLocalError(`Oprirea este deja în rută: ${candidate.name}.`);
      setLocalNote(null);
      return;
    }
    const order = new Map((chosenRoad?.places ?? []).map((item, placeIndex) => [normalizeStopName(item.name), placeIndex]));
    const placeStops = [
      ...middle.filter((stop) => stop.role === "place"),
      { key: newKey(), role: "place" as const, ...candidate },
    ].sort(
      (left, right) =>
        (order.get(normalizeStopName(left.name)) ?? 0) - (order.get(normalizeStopName(right.name)) ?? 0),
    );
    const manuals = middle.filter((stop) => stop.role === "manual");
    const note = result.stop.kind === "existing" ? `Folosim oprirea existentă: ${result.stop.name}.` : null;
    commitStops(orderedStops([...placeStops, ...manuals]), note);
  }

  function addStop(stop: EditorStop, successNote: string | null) {
    const middle = departure.stops.filter((item) => item.role !== "start" && item.role !== "end");
    if (matchingStop(departure.stops, stop)) {
      setLocalError(`Oprirea este deja în rută: ${stop.name}.`);
      setLocalNote(null);
      return;
    }
    commitStops(orderedStops([...middle, stop]), successNote);
    setQuery("");
    setHits([]);
    setNewName("");
    setPlaced(false);
    setAdding(false);
  }

  function addExisting(hit: StopHit) {
    addStop(
      {
        key: newKey(),
        id: hit.id,
        name: hit.name,
        latitude: hit.latitude,
        longitude: hit.longitude,
        role: "manual",
        pending: hit.pending,
      },
      null,
    );
  }

  async function addNewStop() {
    if (savingStop) {
      return;
    }
    if (!placed || !pin) {
      setLocalError("Alege locul cu harta sau cu locația ta.");
      setLocalNote(null);
      return;
    }
    setSavingStop(true);
    try {
      const result = await previewPickupPoint({
        name: newName,
        latitude: pin.latitude,
        longitude: pin.longitude,
        route: previewRoute(departure.stops),
      });
      if (!result.ok) {
        setLocalError(result.error);
        setLocalNote(null);
        return;
      }
      if (result.stop.kind === "existing") {
        addStop(
          {
            key: newKey(),
            id: result.stop.id,
            name: result.stop.name,
            latitude: pin.latitude,
            longitude: pin.longitude,
            role: "manual",
            pending: result.stop.pending,
          },
          `Folosim oprirea existentă: ${result.stop.name}.`,
        );
        return;
      }
      addStop(
        {
          key: newKey(),
          id: null,
          name: result.stop.name,
          latitude: result.stop.latitude,
          longitude: result.stop.longitude,
          role: "manual",
          pending: true,
        },
        null,
      );
    } finally {
      setSavingStop(false);
    }
  }

  function useMyLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocalError("Browserul nu poate citi locația. Pune pinul pe hartă.");
      return;
    }
    setLocating(true);
    setLocalError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPin({
          latitude: roundCoordinate(position.coords.latitude),
          longitude: roundCoordinate(position.coords.longitude),
        });
        setPlaced(true);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setLocalError("Nu am putut citi locația. Pune pinul pe hartă.");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 },
    );
  }

  function moveStop(index: number, direction: -1 | 1) {
    const next = index + direction;
    const item = departure.stops[index];
    const neighbor = departure.stops[next];
    if (!item || !neighbor || item.role === "start" || item.role === "end") {
      return;
    }
    if (neighbor.role === "start" || neighbor.role === "end") {
      return;
    }
    const stops = [...departure.stops];
    stops[index] = neighbor;
    stops[next] = item;
    onChange({ ...departure, stops });
  }

  const shownHits = query.trim().length < 1 ? [] : hits;
  const chosenRoad = roads.find((road) => road.id === chosenRoadId) ?? null;
  const roadsLoading = roadKey.length > 0 && loadedRoadKey !== roadKey;

  return (
    <section className="mt-4 rounded-2xl border border-line bg-paper p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Plecarea {index + 1}</h3>
        {canRemove ? (
          <button type="button" onClick={onRemove} disabled={pending} className="text-sm font-semibold text-danger">
            Șterge plecarea
          </button>
        ) : null}
      </div>

      <CityField
        key={`start-${departure.startCity ?? "empty"}`}
        id={`${idPrefix}-start-city`}
        label="Oraș de plecare"
        selected={departure.startCity}
        disabled={pending}
        onChoose={(cityId) => chooseCity("start", cityId)}
      />
      <StationPicker
        label="Alege stația de plecare"
        stations={startStations}
        loading={startLoading}
        notice={startNotice}
        pending={pending}
        selectedName={start?.name ?? null}
        onChoose={(station) => void chooseStation("start", station)}
      />
      <CityField
        key={`end-${departure.endCity ?? "empty"}`}
        id={`${idPrefix}-end-city`}
        label="Oraș de sosire"
        selected={departure.endCity}
        disabled={pending}
        onChoose={(cityId) => chooseCity("end", cityId)}
      />
      <StationPicker
        label="Alege stația de sosire"
        stations={endStations}
        loading={endLoading}
        notice={endNotice}
        pending={pending}
        selectedName={end?.name ?? null}
        onChoose={(station) => void chooseStation("end", station)}
      />

      {roadKey ? (
        <div className="mt-4">
          <p className="text-sm font-semibold">Drumuri</p>
          {roadsLoading ? <p className="mt-2 text-sm text-muted">Se caută drumurile…</p> : null}
          {roadNotice ? (
            <p role="status" className="mt-2 text-sm leading-6 text-muted">
              {roadNotice}
            </p>
          ) : null}
          {!roadsLoading ? (
          <div className="mt-2 flex flex-col gap-2">
            {roads.map((road) => (
              <button
                key={road.id}
                type="button"
                aria-pressed={road.id === chosenRoadId}
                disabled={pending}
                onClick={() => {
                  setChosenRoadId(road.id);
                  onChange({ ...departure, roadId: road.id });
                }}
                className={choiceClass(road.id === chosenRoadId)}
              >
                <span className="block">{road.title}</span>
                <span className="mt-1 block text-sm font-medium">{road.detail}</span>
              </button>
            ))}
          </div>
          ) : null}
          {!roadsLoading && chosenRoad && chosenRoad.places.length > 0 ? (
            <div className="mt-3">
              <p className="text-sm font-semibold">Oprește în</p>
              <div className="mt-2 flex flex-col gap-2">
                {chosenRoad.places.map((place) => {
                  const ticked = departure.stops.some(
                    (stop) =>
                      stop.role === "place" &&
                      (normalizeStopName(stop.name) === normalizeStopName(place.name) || nearPlace(stop, place)),
                  );
                  return (
                    <button
                      key={`${place.name}-${place.latitude}`}
                      type="button"
                      aria-pressed={ticked}
                      disabled={pending}
                      onClick={() => void togglePlace(place)}
                      className={choiceClass(ticked)}
                    >
                      {ticked ? "✓ " : ""}
                      {place.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <label htmlFor={`${idPrefix}-search`} className="mt-4 block text-sm font-semibold">
        Caută oprirea
      </label>
      <input
        id={`${idPrefix}-search`}
        value={query}
        onChange={(event) => {
          const next = event.target.value;
          setQuery(next);
          if (next.trim().length < 1) {
            setHits([]);
          }
        }}
        disabled={pending}
        className={fieldClassName}
      />
      {shownHits.length > 0 ? (
        <ul className="mt-2 overflow-hidden rounded-xl border border-line">
          {shownHits.map((hit) => (
            <li key={hit.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => addExisting(hit)}
                disabled={pending}
                className="min-h-12 w-full px-3 py-3 text-left text-sm hover:bg-card disabled:opacity-60"
              >
                {hit.name}
                {hit.pending ? <ReviewMark /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <ol className="mt-4 space-y-2">
        {departure.stops.map((stop, stopIndex) => (
          <li key={stop.key} className="rounded-xl border border-line bg-card px-3 py-3">
            <p className="text-sm font-semibold break-words">
              {stopIndex + 1}. {stop.name}
              {stop.pending ? <ReviewMark /> : null}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => moveStop(stopIndex, -1)}
                disabled={pending || stop.role === "start" || stop.role === "end" || stopIndex === 0}
                className="h-10 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-60"
              >
                Sus
              </button>
              <button
                type="button"
                onClick={() => moveStop(stopIndex, 1)}
                disabled={
                  pending || stop.role === "start" || stop.role === "end" || stopIndex === departure.stops.length - 1
                }
                className="h-10 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-60"
              >
                Jos
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...departure, stops: departure.stops.filter((item) => item.key !== stop.key) })}
                disabled={pending}
                className="h-10 rounded-xl border border-line px-3 text-sm font-semibold text-danger disabled:opacity-60"
              >
                Șterge
              </button>
            </div>
          </li>
        ))}
      </ol>

      {adding ? (
        <div className="mt-4">
          <label htmlFor={`${idPrefix}-new-name`} className="text-sm font-semibold">
            Numele punctului
          </label>
          <input
            id={`${idPrefix}-new-name`}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            maxLength={60}
            autoComplete="off"
            disabled={pending || savingStop}
            placeholder="Lukoil DN1B"
            className={fieldClassName}
          />
          <p className="mt-2 text-sm leading-6 text-muted">
            Pune pinul pe hartă și scrie numele, de exemplu „Lukoil DN1B” sau „Stația Peco Ciorani”.
          </p>
          <StopPinMap
            latitude={placed && pin ? pin.latitude : null}
            longitude={placed && pin ? pin.longitude : null}
            bounds={pinMapBounds(departure.startCity, departure.endCity, placed ? pin : null)}
            onPick={(latitude, longitude) => {
              setPin({ latitude, longitude });
              setPlaced(true);
              setLocalError(null);
            }}
          />
          <p className="mt-2 text-sm text-muted">{placed ? "Pin pus pe hartă." : "Pinul nu e pus. Apasă pe hartă."}</p>
          <button type="button" onClick={useMyLocation} disabled={pending || locating || savingStop} className={quietClassName}>
            {locating ? "Se citește locația…" : "Locația mea"}
          </button>
          <button
            type="button"
            onClick={() => void addNewStop()}
            disabled={pending || savingStop || !placed}
            className={primaryClassName}
          >
            Adaugă punctul
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setLocalError(null);
            }}
            disabled={pending || savingStop}
            className={quietClassName}
          >
            Renunță
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} disabled={pending} className={primaryClassName}>
          Adaugă punct de îmbarcare
        </button>
      )}

      {localError ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {localError}
        </p>
      ) : null}
      {!localError && localNote ? <p className="mt-3 text-sm leading-6 text-brand">{localNote}</p> : null}

      <fieldset className="mt-4" disabled={pending}>
        <legend className="text-sm font-semibold">Zile</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {WEEKDAYS.map((day) => {
            const selected = departure.weekdays.includes(day.id);
            return (
              <button
                key={day.id}
                type="button"
                aria-pressed={selected}
                aria-label={day.label}
                onClick={() => {
                  const weekdays = selected
                    ? departure.weekdays.filter((item) => item !== day.id)
                    : [...departure.weekdays, day.id].sort((left, right) => left - right);
                  onChange({ ...departure, weekdays });
                }}
                className={
                  selected
                    ? "h-10 rounded-xl bg-brand px-3 text-sm font-semibold text-white"
                    : "h-10 rounded-xl border border-line bg-card px-3 text-sm font-semibold"
                }
              >
                {day.short}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label htmlFor={`${idPrefix}-time`} className="mt-4 block text-sm font-semibold">
        Ora de plecare
      </label>
      <input
        id={`${idPrefix}-time`}
        type="time"
        value={departure.departsAt}
        onChange={(event) => onChange({ ...departure, departsAt: event.target.value.slice(0, 5) })}
        disabled={pending}
        className={fieldClassName}
      />
      <label htmlFor={`${idPrefix}-price`} className="mt-4 block text-sm font-semibold">
        Preț pentru toată cursa, în RON
      </label>
      <input
        id={`${idPrefix}-price`}
        value={departure.priceRon}
        onChange={(event) => onChange({ ...departure, priceRon: event.target.value })}
        inputMode="numeric"
        disabled={pending}
        className={fieldClassName}
      />
      <DepartureFares departure={departure} pending={pending} onChange={onChange} />
    </section>
  );
}

function DepartureFares({
  departure,
  pending,
  onChange,
}: {
  departure: EditorDeparture;
  pending: boolean;
  onChange: (departure: EditorDeparture) => void;
}) {
  const [cells, setCells] = useState<
    { fromStopId: string; toStopId: string; fromName: string; toName: string; suggestedRon: number; overrideRon: number | null }[]
  >([]);
  const [loadedKey, setLoadedKey] = useState("");
  const price = Number(departure.priceRon.trim());
  const stopKey = departure.stops
    .map((stop) => `${stop.key},${stop.latitude ?? ""},${stop.longitude ?? ""},${stop.name}`)
    .join(";");
  const previewKey = `${price}|${stopKey}`;
  const canPreview = departure.stops.length >= 3 && Number.isInteger(price) && price >= 1 && price <= 999;
  const shown = canPreview && loadedKey === previewKey ? cells : [];

  useEffect(() => {
    if (!canPreview) {
      return;
    }
    let cancel = false;
    const timer = setTimeout(() => {
      void previewSegmentFares({
        priceRon: price,
        stops: departure.stops.map((stop) => ({
          key: stop.key,
          name: stop.name,
          latitude: stop.latitude,
          longitude: stop.longitude,
        })),
      }).then((result) => {
        if (!cancel) {
          setCells(
            result.map((cell) => ({
              fromStopId: cell.fromKey,
              toStopId: cell.toKey,
              fromName: cell.fromName,
              toName: cell.toName,
              suggestedRon: cell.suggestedRon,
              overrideRon: null,
            })),
          );
          setLoadedKey(previewKey);
        }
      });
    }, 350);
    return () => {
      cancel = true;
      clearTimeout(timer);
    };
  }, [canPreview, previewKey, price, departure.stops]);

  if (shown.length === 0) {
    return null;
  }

  return (
    <div className="mt-4">
      <p className="text-sm font-semibold">Prețuri pe segmente</p>
      <p className="mt-1 text-sm leading-6 text-muted">
        Gol înseamnă prețul sugerat, care urmărește prețul întregii curse.
      </p>
      <SegmentFareFields
        cells={shown}
        pending={pending}
        values={departure.fareText}
        onChange={(key, value) => onChange({ ...departure, fareText: { ...departure.fareText, [key]: value } })}
      />
    </div>
  );
}

function CityField({
  id,
  label,
  selected,
  disabled,
  onChoose,
}: {
  id: string;
  label: string;
  selected: CityId | null;
  disabled: boolean;
  onChoose: (cityId: CityId) => void;
}) {
  const [text, setText] = useState(selected ? cityName(selected) : "");
  return (
    <div className="mt-4">
      <PlaceField
        id={id}
        label={label}
        choices={PLACE_CHOICES}
        value={text}
        disabled={disabled}
        onChange={(next) => {
          setText(next);
          const cityId = cityFromText(next);
          if (cityId && cityId !== selected) {
            onChoose(cityId);
            setText(cityName(cityId));
          }
        }}
      />
    </div>
  );
}

function cityFromText(text: string): CityId | null {
  const trimmed = text.trim();
  const folded = normalizeStopName(trimmed);
  const place = PLACES.find(
    (item) => item.id === trimmed || item.slug === trimmed.toLowerCase() || normalizeStopName(item.name) === folded,
  );
  return place && isCityId(place.id) ? place.id : null;
}

/** Coords already on the route. An unsaved pickup is left out so the pin is not measured against itself. */
function previewRoute(stops: readonly EditorStop[]): { latitude: number; longitude: number }[] {
  return stops.flatMap((stop) => {
    if (stop.latitude === null || stop.longitude === null) {
      return [];
    }
    if (stop.role === "manual" && !stop.id) {
      return [];
    }
    return [{ latitude: stop.latitude, longitude: stop.longitude }];
  });
}

function pinMapBounds(
  startCity: CityId | null,
  endCity: CityId | null,
  pin: { latitude: number; longitude: number } | null,
) {
  if (pin) {
    return openStreetMapEmbedBounds(pin.latitude, pin.longitude);
  }
  const points = [startCity, endCity]
    .map((cityId) => (cityId ? placeById(cityId) : undefined))
    .filter((place): place is NonNullable<typeof place> => Boolean(place));
  if (points.length >= 2) {
    return boundsAround(points);
  }
  if (points.length === 1 && points[0]) {
    return openStreetMapEmbedBounds(points[0].latitude, points[0].longitude);
  }
  return ROMANIA_MAP_BOUNDS;
}

function StationPicker({
  label,
  stations,
  loading,
  notice,
  pending,
  selectedName,
  onChoose,
}: {
  label: string;
  stations: StationChoice[];
  loading: boolean;
  notice: string | null;
  pending: boolean;
  selectedName: string | null;
  onChoose: (station: StationChoice) => void;
}) {
  if (!loading && stations.length === 0 && !notice) {
    return null;
  }
  return (
    <div className="mt-3">
      <p className="text-sm font-semibold">{label}</p>
      {loading ? <p className="mt-2 text-sm text-muted">Se încarcă stațiile…</p> : null}
      {notice ? (
        <p role="status" className="mt-2 text-sm leading-6 text-muted">
          {notice}
        </p>
      ) : null}
      <div className="mt-2 flex flex-col gap-2">
        {stations.map((station) => {
          const selected = selectedName !== null && normalizeStopName(selectedName) === normalizeStopName(station.name);
          return (
            <button
              key={station.stopId ?? `${station.name}-${station.latitude ?? "x"}`}
              type="button"
              aria-pressed={selected}
              disabled={pending}
              onClick={() => onChoose(station)}
              className={choiceClass(selected)}
            >
              {station.name}
              {station.pending ? <ReviewMark /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

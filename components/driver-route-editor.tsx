"use client";

import { useActionState, useState } from "react";
import { addDeparturePickup, removeDeparturePickup, saveDepartureFares, type PickupFormState } from "@/app/sofer/rute/actions";
import { SegmentFareFields, type FareField } from "@/components/segment-fare-fields";
import { ReviewMark } from "@/components/review-mark";
import { StopPinMap } from "@/components/stop-pin-map";
import { formatRon } from "@/lib/format";
import { boundsAround, openStreetMapEmbedBounds, ROMANIA_MAP_BOUNDS, roundCoordinate } from "@/lib/phone-position";
import type { DriverRouteEditor as EditorModel, RouteDepartureView, RouteStopView } from "@/lib/pickup-points";

const initialState: PickupFormState = { error: null };

const fieldClassName =
  "mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink";
const primaryClassName =
  "mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep disabled:opacity-60";
const quietClassName =
  "mt-3 h-12 w-full rounded-xl border border-line bg-paper text-base font-semibold text-ink hover:bg-card disabled:opacity-60";

export type PickupPrefill = {
  departureId: string;
  name: string;
  latitude: number;
  longitude: number;
  afterPosition: number;
};

export function DriverRouteEditor({
  editor,
  prefill = null,
}: {
  editor: EditorModel;
  prefill?: PickupPrefill | null;
}) {
  return (
    <div className="mt-6 flex flex-col gap-6">
      {editor.directions.map((direction) => (
        <section key={direction.id} className="rounded-3xl border border-line bg-card p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">{direction.directionLabel}</h2>
            <p className="text-sm font-semibold text-muted">{direction.statusLabel}</p>
          </div>
          {direction.departures.length === 0 ? (
            <p className="mt-3 text-sm leading-6">Nicio plecare pe direcția asta.</p>
          ) : (
            direction.departures.map((departure, index) => (
              <DepartureBlock
                key={departure.id}
                driverId={editor.driverId}
                departure={departure}
                index={index}
                prefill={prefill && prefill.departureId === departure.id ? prefill : null}
              />
            ))
          )}
        </section>
      ))}
    </div>
  );
}

function DepartureBlock({
  driverId,
  departure,
  index,
  prefill,
}: {
  driverId: string;
  departure: RouteDepartureView;
  index: number;
  prefill: PickupPrefill | null;
}) {
  return (
    <div className="mt-4 rounded-2xl border border-line bg-paper p-3">
      <h3 className="text-base font-semibold">Plecarea {index + 1}</h3>
      <p className="mt-1 text-sm leading-6 text-muted">
        {departure.weekdaysLabel} · <span className="tabular-nums">{departure.departsAt}</span> ·{" "}
        {formatRon(departure.priceRon)}
      </p>
      <ol className="mt-3 flex flex-col gap-2">
        {departure.stops.map((stop, stopIndex) => (
          <li key={`${stop.id}-${stop.position}`} className="rounded-xl border border-line bg-card px-3 py-3">
            <p className="text-sm font-semibold break-words">
              {stopIndex + 1}. {stop.name}
              {stop.pending ? <ReviewMark /> : null}
            </p>
            {stop.removable ? (
              <RemoveStopForm driverId={driverId} departureId={departure.id} position={stopIndex} />
            ) : null}
          </li>
        ))}
      </ol>
      <FareOverrideForm driverId={driverId} departure={departure} />
      {departure.stops.length >= 2 ? (
        <AddPickupForm driverId={driverId} departure={departure} prefill={prefill} />
      ) : null}
    </div>
  );
}

function FareOverrideForm({
  driverId,
  departure,
}: {
  driverId: string;
  departure: RouteDepartureView;
}) {
  const cells: FareField[] = departure.fares
    .filter((cell) => !cell.locked)
    .map((cell) => ({
      fromStopId: cell.fromStopId,
      toStopId: cell.toStopId,
      fromName: cell.fromName,
      toName: cell.toName,
      suggestedRon: cell.suggestedRon,
      overrideRon: cell.overrideRon,
    }));
  const [state, action, pending] = useActionState(saveDepartureFares, initialState);
  if (cells.length === 0) {
    return null;
  }
  const formKey = cells.map((cell) => `${cell.fromStopId}:${cell.toStopId}:${cell.overrideRon ?? ""}`).join("|");
  return (
    <form key={formKey} action={action} className="mt-4">
      <input type="hidden" name="driverId" value={driverId} />
      <input type="hidden" name="departureId" value={departure.id} />
      <h4 className="text-sm font-semibold">Prețuri pe segmente</h4>
      <p className="mt-1 text-sm leading-6 text-muted">
        Gol înseamnă prețul sugerat. Cursa întreagă rămâne prețul de mai sus.
      </p>
      <SegmentFareFields cells={cells} named pending={pending} />
      {state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={primaryClassName}>
        {pending ? "Se salvează…" : "Salvează prețurile"}
      </button>
    </form>
  );
}

function RemoveStopForm({
  driverId,
  departureId,
  position,
}: {
  driverId: string;
  departureId: string;
  position: number;
}) {
  const [state, action, pending] = useActionState(removeDeparturePickup, initialState);
  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="driverId" value={driverId} />
      <input type="hidden" name="departureId" value={departureId} />
      <input type="hidden" name="position" value={String(position)} />
      {state.error ? (
        <p role="alert" className="mb-2 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="text-sm font-semibold text-danger disabled:opacity-60">
        Scoate punctul
      </button>
    </form>
  );
}

function AddPickupForm({
  driverId,
  departure,
  prefill,
}: {
  driverId: string;
  departure: RouteDepartureView;
  prefill: PickupPrefill | null;
}) {
  const [state, action, pending] = useActionState(addDeparturePickup, initialState);
  const [open, setOpen] = useState(Boolean(prefill));
  const [name, setName] = useState(prefill?.name ?? "");
  const [afterPosition, setAfterPosition] = useState(prefill ? String(prefill.afterPosition) : "0");
  const [pin, setPin] = useState<{ latitude: number; longitude: number } | null>(
    prefill ? { latitude: prefill.latitude, longitude: prefill.longitude } : null,
  );
  const [placed, setPlaced] = useState(Boolean(prefill));
  const [locating, setLocating] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const gaps = departure.stops.slice(0, -1);
  const chosen = gaps.some((stop, index) => String(index) === afterPosition) ? afterPosition : "0";

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={primaryClassName}>
        Adaugă punct de îmbarcare
      </button>
    );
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

  return (
    <form action={action} className="mt-4">
      <input type="hidden" name="driverId" value={driverId} />
      <input type="hidden" name="departureId" value={departure.id} />
      <input type="hidden" name="latitude" value={placed && pin ? String(pin.latitude) : ""} />
      <input type="hidden" name="longitude" value={placed && pin ? String(pin.longitude) : ""} />
      <label htmlFor={`after-${departure.id}`} className="text-sm font-semibold">
        Adaugă după
      </label>
      <select
        id={`after-${departure.id}`}
        name="afterPosition"
        value={chosen}
        onChange={(event) => setAfterPosition(event.target.value)}
        disabled={pending}
        className={fieldClassName}
      >
        {gaps.map((stop, index) => (
          <option key={`${stop.id}-${stop.position}`} value={String(index)}>
            {index + 1}. {stop.name}
          </option>
        ))}
      </select>
      <label htmlFor={`name-${departure.id}`} className="mt-4 block text-sm font-semibold">
        Numele punctului
      </label>
      <input
        id={`name-${departure.id}`}
        name="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={60}
        autoComplete="off"
        disabled={pending}
        placeholder="Lukoil DN1B"
        className={fieldClassName}
      />
      <p className="mt-2 text-sm leading-6 text-muted">
        Pune pinul pe hartă și scrie numele, de exemplu „Lukoil DN1B” sau „Stația Peco Ciorani”.
      </p>
      {prefill ? (
        <p className="mt-2 text-sm leading-6">Cerere de îmbarcare în {prefill.name}. Un tap pe Adaugă punctul o trimite la verificare.</p>
      ) : null}
      <StopPinMap
        latitude={placed && pin ? pin.latitude : null}
        longitude={placed && pin ? pin.longitude : null}
        bounds={departureBounds(departure.stops, placed ? pin : null)}
        onPick={(latitude, longitude) => {
          setPin({ latitude, longitude });
          setPlaced(true);
          setLocalError(null);
        }}
      />
      <p className="mt-2 text-sm text-muted">{placed ? "Pin pus pe hartă." : "Pinul nu e pus. Apasă pe hartă."}</p>
      <button type="button" onClick={useMyLocation} disabled={pending || locating} className={quietClassName}>
        {locating ? "Se citește locația…" : "Locația mea"}
      </button>
      {localError || state.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {localError ?? state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending || !placed} className={primaryClassName}>
        Adaugă punctul
      </button>
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setLocalError(null);
        }}
        disabled={pending}
        className={quietClassName}
      >
        Renunță
      </button>
    </form>
  );
}

function departureBounds(
  stops: readonly RouteStopView[],
  pin: { latitude: number; longitude: number } | null,
) {
  if (pin) {
    return openStreetMapEmbedBounds(pin.latitude, pin.longitude);
  }
  const points = stops.flatMap((stop) =>
    stop.latitude === null || stop.longitude === null
      ? []
      : [{ latitude: stop.latitude, longitude: stop.longitude }],
  );
  if (points.length >= 2) {
    return boundsAround(points);
  }
  if (points.length === 1 && points[0]) {
    return openStreetMapEmbedBounds(points[0].latitude, points[0].longitude);
  }
  return ROMANIA_MAP_BOUNDS;
}

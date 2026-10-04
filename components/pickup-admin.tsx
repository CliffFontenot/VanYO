"use client";

import { useActionState } from "react";
import { approvePickupPoint, mergePickupPoint, rejectPickupPoint, type RouteDecisionState } from "@/app/admin/actions";
import type { PendingPickup } from "@/lib/pickup-points";

const initialState: RouteDecisionState = { error: null };

export function PickupAdmin({ points }: { points: PendingPickup[] }) {
  return (
    <section className="mt-8">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Puncte de îmbarcare</h2>
      {points.length === 0 ? (
        <p className="mt-3 text-sm leading-6">Niciun punct în verificare.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {points.map((point) => (
            <li key={point.id} className="rounded-3xl border border-line bg-card p-4">
              <p className="font-semibold break-words">{point.name}</p>
              <p className="mt-1 text-sm break-words text-muted">{point.placeName}</p>
              <p className="mt-1 text-sm">
                <a
                  href={point.mapUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-brand underline underline-offset-2 hover:underline"
                >
                  {point.latitude.toFixed(6)}, {point.longitude.toFixed(6)}
                </a>
              </p>
              <p className="mt-2 text-sm break-words">
                {point.driverName} · {departureCountLabel(point.departureCount)}
              </p>
              <p className="mt-1 text-sm text-muted">{point.createdLabel}</p>
              <ApproveForm point={point} />
              <RejectForm id={point.id} />
              <MergeForm point={point} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ApproveForm({ point }: { point: PendingPickup }) {
  const [state, action, pending] = useActionState(approvePickupPoint, initialState);
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="stopId" value={point.id} />
      <label htmlFor={`approve-${point.id}`} className="text-sm font-semibold">
        Nume corectat, opțional
      </label>
      <input
        id={`approve-${point.id}`}
        name="name"
        defaultValue=""
        maxLength={60}
        autoComplete="off"
        disabled={pending}
        placeholder={point.name}
        className="mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink"
      />
      {state.error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-3 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
      >
        Aprobă
      </button>
    </form>
  );
}

function RejectForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(rejectPickupPoint, initialState);
  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="stopId" value={id} />
      {state.error ? (
        <p role="alert" className="mb-2 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="h-12 w-full rounded-xl border border-line bg-paper text-base font-semibold text-danger disabled:opacity-60"
      >
        Respinge
      </button>
    </form>
  );
}

function MergeForm({ point }: { point: PendingPickup }) {
  const [state, action, pending] = useActionState(mergePickupPoint, initialState);
  if (point.candidates.length === 0) {
    return <p className="mt-3 text-sm leading-6 text-muted">Niciun punct aprobat în 500 m.</p>;
  }
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="stopId" value={point.id} />
      <label htmlFor={`merge-${point.id}`} className="text-sm font-semibold">
        Unește cu…
      </label>
      <select
        id={`merge-${point.id}`}
        name="targetId"
        defaultValue=""
        disabled={pending}
        className="mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink"
      >
        <option value="">Alege punctul</option>
        {point.candidates.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.name} · {candidate.placeName} · {candidate.distanceMeters} m
          </option>
        ))}
      </select>
      {state.error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-3 h-12 w-full rounded-xl border border-line bg-paper text-base font-semibold text-ink hover:bg-card disabled:opacity-60"
      >
        Unește
      </button>
    </form>
  );
}

function departureCountLabel(count: number): string {
  if (count === 1) {
    return "1 plecare";
  }
  return `${count} plecări`;
}

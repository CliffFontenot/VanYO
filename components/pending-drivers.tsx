"use client";

import { useActionState } from "react";
import { approveDriverRoute, rejectDriverRoute, type RouteDecisionState } from "@/app/admin/actions";
import { formatRon } from "@/lib/format";
import type { PendingDriverView } from "@/lib/drivers";

const initialState: RouteDecisionState = { error: null };

export function PendingDrivers({ drivers }: { drivers: PendingDriverView[] }) {
  return (
    <section className="mt-6">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Șoferi în așteptare</h2>
      {drivers.length === 0 ? (
        <p className="mt-3 text-sm leading-6">Niciun șofer în așteptare.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {drivers.map((driver) => (
            <li key={driver.id} className="rounded-3xl border border-line bg-card p-4">
              <p className="font-semibold break-words">{driver.name}</p>
              <p className="mt-1 text-sm text-muted break-words">
                {driver.phone}
                {driver.plate ? ` · ${driver.plate}` : ""}
                {driver.seats > 0 ? ` · ${driver.seats} locuri` : ""}
              </p>
              <p className="mt-1 text-sm text-muted">Cod recomandare: {driver.referralCode}</p>
              <ul className="mt-3 flex flex-col gap-3">
                {driver.routes.map((route) => (
                  <li key={route.id} className="rounded-2xl border border-line bg-paper p-3">
                    <p className="text-sm font-semibold">{route.directionLabel}</p>
                    <ul className="mt-2 flex flex-col gap-2">
                      {route.departures.map((departure) => (
                        <li key={departure.id}>
                          <p className="text-sm font-semibold">
                            {departure.departsAt} · {formatRon(departure.priceRon)}
                          </p>
                          <p className="mt-1 text-sm">{departure.stopNames.join(" → ")}</p>
                          <p className="mt-1 text-sm text-muted">{departure.weekdaysLabel}</p>
                        </li>
                      ))}
                    </ul>
                    <RouteDecision routeId={route.id} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RouteDecision({ routeId }: { routeId: string }) {
  const [approveState, approve, approvePending] = useActionState(approveDriverRoute, initialState);
  const [rejectState, reject, rejectPending] = useActionState(rejectDriverRoute, initialState);
  const error = approveState.error ?? rejectState.error;
  const pending = approvePending || rejectPending;

  return (
    <div className="mt-3">
      {error ? (
        <p role="alert" className="mb-2 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <form action={approve} className="flex-1">
          <input type="hidden" name="routeId" value={routeId} />
          <button
            type="submit"
            disabled={pending}
            className="h-11 w-full rounded-xl bg-brand text-sm font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
          >
            Aprobă
          </button>
        </form>
        <form action={reject} className="flex-1">
          <input type="hidden" name="routeId" value={routeId} />
          <button
            type="submit"
            disabled={pending}
            className="h-11 w-full rounded-xl border border-line bg-card text-sm font-semibold text-danger disabled:opacity-60"
          >
            Respinge
          </button>
        </form>
      </div>
    </div>
  );
}

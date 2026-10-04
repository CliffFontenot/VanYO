"use client";

import { useActionState } from "react";
import { deleteWaitlistEntry, type RouteDecisionState } from "@/app/admin/actions";
import { BRAND_NAME } from "@/lib/brand";
import type { ManualWaitlistGroup, WaitlistRouteGroup } from "@/lib/waitlist-public";

const initialState: RouteDecisionState = { error: null };

export function WaitlistAdmin({ groups }: { groups: WaitlistRouteGroup[] }) {
  return (
    <section className="mt-8">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Anunță-mă</h2>
      {groups.length === 0 ? (
        <p className="mt-3 text-sm leading-6">Nicio înscriere.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {groups.map((group) => (
            <li key={group.key} className="rounded-3xl border border-line bg-card p-4">
              <p className="font-semibold break-words">{group.routeLabel}</p>
              <p className="mt-1 text-sm font-semibold text-brand">{group.countLabel}</p>
              <ul className="mt-3 flex flex-col gap-3">
                {group.entries.map((entry) => (
                  <li key={entry.id} className="rounded-2xl border border-line bg-paper p-3">
                    {entry.phone ? <p className="text-sm break-words">{entry.phone}</p> : null}
                    {entry.email ? <p className="text-sm break-words">{entry.email}</p> : null}
                    {entry.note ? <p className="mt-1 text-sm leading-6 break-words">{entry.note}</p> : null}
                    <p className="mt-1 text-sm text-muted">{entry.createdLabel}</p>
                    <DeleteEntry id={entry.id} />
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

export function ManualWaitlistAdmin({ groups }: { groups: ManualWaitlistGroup[] }) {
  return (
    <section className="mt-8">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">De anunțat manual</h2>
      <p className="mt-3 text-sm leading-6 text-muted">
        Telefon sau e-mail pentru o localitate. {BRAND_NAME} nu trimite SMS sau e-mail.
      </p>
      {groups.length === 0 ? (
        <p className="mt-3 text-sm leading-6">Nicio înscriere.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {groups.map((group) => (
            <li key={group.localityId} className="rounded-3xl border border-line bg-card p-4">
              <p className="font-semibold break-words">{group.localityLabel}</p>
              <ul className="mt-3 flex flex-col gap-3">
                {group.entries.map((entry) => (
                  <li key={`${group.localityId}:${entry.id}`} className="rounded-2xl border border-line bg-paper p-3">
                    <p className="text-sm font-semibold break-words">{entry.routeLabel}</p>
                    {entry.phone ? <p className="mt-1 text-sm break-words">{entry.phone}</p> : null}
                    {entry.email ? <p className="text-sm break-words">{entry.email}</p> : null}
                    {entry.note ? <p className="mt-1 text-sm leading-6 break-words">{entry.note}</p> : null}
                    <p className="mt-1 text-sm text-muted">{entry.createdLabel}</p>
                    <DeleteEntry id={entry.id} />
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

function DeleteEntry({ id }: { id: string }) {
  const [state, action, pending] = useActionState(deleteWaitlistEntry, initialState);
  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="id" value={id} />
      {state.error ? (
        <p role="alert" className="mb-2 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="h-11 rounded-xl px-3 text-sm font-semibold text-danger disabled:opacity-60"
      >
        Șterge
      </button>
    </form>
  );
}

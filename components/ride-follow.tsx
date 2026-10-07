"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { RebookActions } from "@/components/rebook-actions";
import { RunLabel } from "@/components/run-label";
import { SampleBadge } from "@/components/sample-badge";
import { StatusPill } from "@/components/status-pill";
import { openStreetMapBoundsUrl, openStreetMapEmbedUrl, ROMANIA_MAP_BOUNDS } from "@/lib/phone-position";
import {
  RIDE_FOLLOW_POLL_MS,
  RIDE_SHARE_LIMIT_MESSAGE,
  RIDE_SHARE_UNKNOWN_MESSAGE,
  isRideFollowView,
  type RideFollowView,
} from "@/lib/ride-share-public";
import type { TripStatus } from "@/lib/trip-status";

export function RideFollow({
  token,
  initial,
  receiptPath = null,
  againHref = null,
  returnHref = null,
}: {
  token: string;
  initial: RideFollowView;
  receiptPath?: string | null;
  againHref?: string | null;
  returnHref?: string | null;
}) {
  const [view, setView] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (closed) {
      return undefined;
    }
    let stopped = false;
    const pull = () => {
      void fetch(`/api/urmareste/${encodeURIComponent(token)}`, { cache: "no-store" })
        .then(async (response) => {
          if (stopped) {
            return;
          }
          if (response.status === 410) {
            setProblem(await readMessage(response, RIDE_SHARE_UNKNOWN_MESSAGE));
            setClosed(true);
            return;
          }
          if (response.status === 429) {
            setProblem(await readMessage(response, RIDE_SHARE_LIMIT_MESSAGE));
            setClosed(true);
            return;
          }
          if (!response.ok) {
            return;
          }
          const body: unknown = await response.json();
          if (isRideFollowView(body)) {
            setView(body);
            setProblem(null);
          }
        })
        .catch(() => undefined);
    };
    const id = window.setInterval(pull, RIDE_FOLLOW_POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [closed, token]);

  if (closed) {
    return <RideFollowDenied message={problem ?? RIDE_SHARE_UNKNOWN_MESSAGE} />;
  }

  const status: TripStatus = {
    code: view.statusCode,
    label: view.statusLabel,
    minutesLabel: view.minutesLabel,
    riderReported: false,
    operatorSet: false,
  };
  // Same OpenStreetMap embed the drive mini map uses. No API key and no other map library.
  const mapUrl =
    view.live && view.latitude !== null && view.longitude !== null
      ? openStreetMapEmbedUrl(view.latitude, view.longitude)
      : openStreetMapBoundsUrl(ROMANIA_MAP_BOUNDS);
  const showDriver = view.driverFirstName !== null || view.plate !== null;

  return (
    <article>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Urmărește cursa</h1>
        <div className="flex flex-wrap items-center gap-2">
          {view.sample ? <SampleBadge /> : null}
          <StatusPill status={status} />
          {view.minutesLabel ? (
            <p className="text-sm font-semibold tabular-nums">{view.minutesLabel}</p>
          ) : null}
          <RunLabel code={view.runCode} />
        </div>
      </div>
      <p className="mt-3 text-sm font-semibold tracking-wide text-muted uppercase">Traseu</p>
      <p className="mt-1 text-lg font-semibold break-words">{view.stops.join(" → ")}</p>
      <p className="mt-1 text-muted capitalize">{view.dateLabel}</p>

      <section className="mt-6 rounded-3xl border border-line bg-card p-4">
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Plecare</dt>
            <dd className="mt-1 font-display font-extrabold tracking-tight text-3xl leading-none tabular-nums">
              <time dateTime={`${view.date}T${view.departsAt}`}>{view.departsAt}</time>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Sosire</dt>
            <dd className="mt-1 font-display font-extrabold tracking-tight text-3xl leading-none tabular-nums">
              <time dateTime={`${view.date}T${view.arrivesAt}`}>{view.arrivesAt}</time>
            </dd>
          </div>
        </dl>
      </section>

      <section className="mt-4 rounded-3xl border border-line bg-card p-4" aria-label="Poziția autobuzului">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Poziția autobuzului</h2>
        <div className="mt-3 h-64 overflow-hidden rounded-2xl border border-line">
          <iframe
            title="Harta autobuzului"
            src={mapUrl}
            className="h-full w-full"
            referrerPolicy="no-referrer"
          />
        </div>
        {view.updatedLabel ? (
          <p className="mt-3 text-sm text-muted" data-testid="ride-updated">
            {view.updatedLabel}
          </p>
        ) : null}
        {view.locationNote ? (
          <p className="mt-3 text-sm font-medium text-ink" data-testid="ride-live-note">
            {view.locationNote}
          </p>
        ) : null}
        <p className="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">{view.etaCaption}</p>
        <p className="mt-1 font-display font-extrabold tracking-tight text-3xl leading-none tabular-nums text-brand-deep" data-testid="ride-eta">
          {view.etaLabel}
        </p>
      </section>

      {showDriver ? (
        <dl className="mt-4 grid grid-cols-2 gap-4 rounded-3xl border border-line bg-card p-4 text-sm">
          {view.driverFirstName ? (
            <div>
              <dt className="text-muted">Șofer</dt>
              <dd className="mt-1 font-semibold">{view.driverFirstName}</dd>
            </div>
          ) : null}
          {view.plate ? (
            <div>
              <dt className="text-muted">Număr</dt>
              <dd className="mt-1 font-semibold tabular-nums">{view.plate}</dd>
            </div>
          ) : null}
        </dl>
      ) : view.operatorName ? (
        <dl className="mt-4 rounded-3xl border border-line bg-card p-4 text-sm">
          <dt className="text-muted">Operator</dt>
          <dd className="mt-1 font-semibold">{view.operatorName}</dd>
        </dl>
      ) : null}
      {receiptPath ? (
        <p className="mt-4 text-sm">
          <Link href={receiptPath} className="font-semibold text-brand underline-offset-2 hover:underline">
            Confirmare de plată
          </Link>
        </p>
      ) : null}
      <RebookActions againHref={againHref} returnHref={returnHref} />
    </article>
  );
}

function RideFollowDenied({ message }: { message: string }) {
  return (
    <article>
      <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Urmărește cursa</h1>
      <p role="alert" className="mt-4 text-base font-medium text-ink">
        {message}
      </p>
    </article>
  );
}

async function readMessage(response: Response, fallback: string): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (!body || typeof body !== "object" || !("message" in body)) {
    return fallback;
  }
  const message = (body as { message: unknown }).message;
  if (typeof message !== "string" || message.length === 0 || message.length > 200) {
    return fallback;
  }
  return message;
}

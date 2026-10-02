"use client";

import { useEffect, useState } from "react";
import { readPhonePosition } from "@/app/trips/actions";
import { LiveLocation } from "@/components/live-location";
import { formatClockRo } from "@/lib/format";
import {
  POSITION_POLL_MS,
  isFreshPosition,
  openStreetMapEmbedUrl,
  updatedAgoLabel,
  type PhoneFix,
} from "@/lib/phone-position";

export function TripPosition({
  tripId,
  locationUrl,
  position,
  now,
}: {
  tripId: string;
  locationUrl: string | null;
  position: PhoneFix | null;
  now: number;
}) {
  const [fix, setFix] = useState(position);
  const [clock, setClock] = useState(now);

  useEffect(() => {
    let stopped = false;
    const pull = () => {
      void readPhonePosition(tripId)
        .then((next) => {
          if (stopped) {
            return;
          }
          setFix(next);
          setClock(Date.now());
        })
        .catch(() => undefined);
    };
    const tick = window.setInterval(() => {
      if (!stopped) {
        setClock(Date.now());
      }
    }, POSITION_POLL_MS);
    pull();
    const poll = window.setInterval(pull, POSITION_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        pull();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      window.clearInterval(tick);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [tripId]);

  if (fix) {
    const fresh = isFreshPosition(fix.recordedAt, clock);
    const mapUrl = openStreetMapEmbedUrl(fix.latitude, fix.longitude);
    return (
      <>
        <section className="mt-4 rounded-3xl border border-line bg-card p-4" aria-label="Locație live">
          <h2 className="font-display text-2xl leading-none text-pine-deep">Locație live</h2>
          {fresh ? (
            <p className="mt-3 text-lg font-semibold">Autobuzul este în curs</p>
          ) : (
            <p className="mt-3 text-lg font-semibold text-danger">Locație neactualizată</p>
          )}
          <p className="mt-1 text-sm text-muted">
            {fresh ? "" : "Ultima poziție primită. "}
            {updatedAgoLabel(fix.recordedAt, clock)} ({formatClockRo(fix.recordedAt)})
          </p>
          <p className="mt-1 text-xs text-muted tabular-nums" data-testid="trip-position-coords">
            Poziție: {fix.latitude.toFixed(5)}, {fix.longitude.toFixed(5)}
          </p>
          <div
            className={`relative mt-3 h-64 overflow-hidden rounded-2xl border border-line${fresh ? "" : " opacity-60"}`}
          >
            <iframe
              title="Harta autobuzului"
              src={mapUrl}
              className="h-full w-full"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
        </section>
        {!fresh && locationUrl ? <LiveLocation url={locationUrl} /> : null}
      </>
    );
  }

  return <LiveLocation url={locationUrl} />;
}

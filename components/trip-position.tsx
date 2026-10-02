"use client";

import { useEffect, useState } from "react";
import { readPhonePosition } from "@/app/trips/actions";
import { LiveLocation } from "@/components/live-location";
import {
  POSITION_INTERVAL_MS,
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
    }, POSITION_INTERVAL_MS);
    pull();
    const poll = window.setInterval(pull, POSITION_INTERVAL_MS);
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

  if (fix && isFreshPosition(fix.recordedAt, clock)) {
    const mapUrl = openStreetMapEmbedUrl(fix.latitude, fix.longitude);
    return (
      <section className="mt-4 rounded-3xl border border-line bg-card p-4" aria-label="Locație live">
        <h2 className="font-display text-2xl leading-none text-pine-deep">Locație live</h2>
        <p className="mt-3 text-lg font-semibold">Autobuzul este în curs</p>
        <p className="mt-1 text-sm text-muted">{updatedAgoLabel(fix.recordedAt, clock)}</p>
        <div className="relative mt-3 h-64 overflow-hidden rounded-2xl border border-line">
          <iframe
            title="Harta autobuzului"
            src={mapUrl}
            className="h-full w-full"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-paper bg-gold shadow"
          />
        </div>
      </section>
    );
  }

  return (
    <>
      {fix ? (
        <p className="mt-4 rounded-2xl border border-dashed border-line bg-card px-4 py-3 text-sm font-semibold leading-6">
          Locație neactualizată
        </p>
      ) : null}
      <LiveLocation url={locationUrl} />
    </>
  );
}

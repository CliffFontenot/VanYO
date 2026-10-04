"use client";

import { useState } from "react";
import type { PhoneTracking, PhonePoint } from "@/components/phone-tracker";
import { distanceMeters, openStreetMapBoundsUrl, openStreetMapEmbedUrl, ROMANIA_MAP_BOUNDS } from "@/lib/phone-position";

/** Reload the map iframe only after a real move, not on every GPS tick. */
const MAP_MOVE_METERS = 8;

export function DriveMiniMap({ tracking }: { tracking: PhoneTracking }) {
  const [shown, setShown] = useState<PhonePoint | null>(null);
  const fix = tracking.localFix;
  if (fix && (!shown || distanceMeters(shown, fix) >= MAP_MOVE_METERS)) {
    setShown(fix);
  }

  if (!tracking.active) {
    return null;
  }

  return (
    <section className="mt-4 rounded-3xl border border-line bg-card p-4" aria-label="Poziția telefonului">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Poziția telefonului</h2>
      <div className="mt-3 h-44 overflow-hidden rounded-2xl border border-line">
        <iframe
          title="Harta telefonului"
          src={
            shown
              ? openStreetMapEmbedUrl(shown.latitude, shown.longitude)
              : openStreetMapBoundsUrl(ROMANIA_MAP_BOUNDS)
          }
          className="h-full w-full"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </div>
      <p className="mt-3 text-sm tabular-nums" data-testid="drive-sent-position">
        Poziție trimisă:{" "}
        {tracking.lastSent
          ? `${tracking.lastSent.latitude.toFixed(5)}, ${tracking.lastSent.longitude.toFixed(5)}`
          : "încă nimic"}
      </p>
      <p className="mt-1 text-sm text-muted tabular-nums" data-testid="drive-sent-stats">
        Actualizări trimise: {tracking.sentCount} · Distanță de la start: {tracking.movedMeters} m
      </p>
    </section>
  );
}

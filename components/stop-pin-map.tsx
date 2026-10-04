"use client";

import { openStreetMapEmbedBounds, openStreetMapEmbedUrl, roundCoordinate } from "@/lib/phone-position";

/** OpenStreetMap embed with a tap layer. The tap uses the same box as the iframe. */
export function StopPinMap({
  latitude,
  longitude,
  onPick,
}: {
  latitude: number;
  longitude: number;
  onPick: (latitude: number, longitude: number) => void;
}) {
  return (
    <div className="relative mt-3 h-64 overflow-hidden rounded-2xl border border-line">
      <iframe
        title="Harta opririi"
        src={openStreetMapEmbedUrl(latitude, longitude)}
        className="pointer-events-none h-full w-full"
        referrerPolicy="no-referrer-when-downgrade"
      />
      <button
        type="button"
        aria-label="Pune pinul pe hartă"
        className="absolute inset-0 cursor-crosshair"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) {
            return;
          }
          const x = (event.clientX - rect.left) / rect.width;
          const y = (event.clientY - rect.top) / rect.height;
          const bounds = openStreetMapEmbedBounds(latitude, longitude);
          const longitudePick = bounds.west + x * (bounds.east - bounds.west);
          const latitudePick = bounds.north - y * (bounds.north - bounds.south);
          onPick(roundCoordinate(latitudePick), roundCoordinate(longitudePick));
        }}
      />
    </div>
  );
}

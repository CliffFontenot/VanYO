"use client";

import {
  openStreetMapBoundsUrl,
  openStreetMapEmbedBounds,
  ROMANIA_MAP_BOUNDS,
  roundCoordinate,
  type MapBounds,
} from "@/lib/phone-position";

/** OpenStreetMap embed with a tap layer. The tap uses the same box as the iframe. */
export function StopPinMap({
  latitude,
  longitude,
  bounds,
  onPick,
}: {
  latitude?: number | null;
  longitude?: number | null;
  bounds?: MapBounds;
  onPick: (latitude: number, longitude: number) => void;
}) {
  const marker =
    typeof latitude === "number" && typeof longitude === "number" ? { latitude, longitude } : null;
  const box = bounds ?? (marker ? openStreetMapEmbedBounds(marker.latitude, marker.longitude) : ROMANIA_MAP_BOUNDS);
  return (
    <div className="relative mt-3 h-64 overflow-hidden rounded-2xl border border-line">
      <iframe
        title="Harta opririi"
        src={openStreetMapBoundsUrl(box, marker)}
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
          const longitudePick = box.west + x * (box.east - box.west);
          const latitudePick = box.north - y * (box.north - box.south);
          onPick(roundCoordinate(latitudePick), roundCoordinate(longitudePick));
        }}
      />
    </div>
  );
}

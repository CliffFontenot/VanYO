import { formatRon, formatTripCount } from "@/lib/format";
import { BrandShareCard, OG_CONTENT_TYPE, OG_SIZE, RouteShareCard, cardResponse } from "@/lib/og";
import { parseRouteSlug } from "@/lib/places";
import { corridorStops, loadPairDepartures } from "@/lib/route-page";

export const alt = "Rută Drum Bun";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ pereche: string }> }) {
  const { pereche } = await params;
  const pair = parseRouteSlug(pereche);
  if (!pair) {
    return cardResponse(<BrandShareCard headline="Pagină negăsită" lede="Rute" />);
  }
  const stops = corridorStops(pair);
  if (!stops) {
    return cardResponse(
      <RouteShareCard
        from={pair.from.name}
        to={pair.to.name}
        detail="Încă nu avem curse"
        countLabel="Anunță-mă"
        priceLabel={null}
      />,
    );
  }
  let detail = "Orare și prețuri";
  let countLabel = "Microbuz";
  let priceLabel: string | null = null;
  try {
    const trips = await loadPairDepartures(stops.from, stops.to);
    let lowest: number | null = null;
    for (const trip of trips) {
      if (lowest === null || trip.priceRon < lowest) {
        lowest = trip.priceRon;
      }
    }
    detail = "Următoarele 7 zile";
    countLabel = formatTripCount(trips.length);
    priceLabel = lowest === null ? null : `de la ${formatRon(lowest)}`;
  } catch {
    console.error("[rute] preview card failed");
  }
  return cardResponse(
    <RouteShareCard
      from={pair.from.name}
      to={pair.to.name}
      detail={detail}
      countLabel={countLabel}
      priceLabel={priceLabel}
    />,
  );
}

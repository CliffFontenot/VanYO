import { formatRon, formatTripCount } from "@/lib/format";
import { BrandShareCard, OG_CONTENT_TYPE, OG_SIZE, RouteShareCard, cardResponse } from "@/lib/og";
import { parseRouteSlug } from "@/lib/places";
import { loadPairDepartures, pairEnds } from "@/lib/route-page";

export const alt = "Rută Drum Bun";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ pereche: string }> }) {
  const { pereche } = await params;
  const pair = parseRouteSlug(pereche);
  if (!pair) {
    return cardResponse(<BrandShareCard headline="Pagină negăsită" lede="Rute" />);
  }
  const ends = pairEnds(pair);
  let detail = "Încă nu avem curse";
  let countLabel = "Anunță-mă";
  let priceLabel: string | null = null;
  try {
    const trips = ends ? await loadPairDepartures(ends.from, ends.to) : [];
    if (trips.length === 0) {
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

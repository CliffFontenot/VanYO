import { connection } from "next/server";
import { BRAND_NAME } from "@/lib/brand";
import { getDeparture } from "@/lib/departures";
import { formatDateRo, formatRon } from "@/lib/format";
import { BrandShareCard, TripShareCard, cardResponse } from "@/lib/og";
import { fareFor, resolveTripSegment } from "@/lib/segment-fares";
import { SAMPLE_LABEL } from "@/lib/trips";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const trip = await getDeparture(url.searchParams.get("id") ?? "");
  if (!trip) {
    return cardResponse(<BrandShareCard headline="Cursă negăsită" lede={BRAND_NAME} />);
  }
  const segment = await resolveTripSegment(trip, url.searchParams.get("from") ?? "", url.searchParams.get("to") ?? "");
  const fare = (await fareFor(trip, segment.fromStopId, segment.toStopId)) ?? trip.priceRon;
  return cardResponse(
    <TripShareCard
      from={segment.fromName}
      to={segment.toName}
      dateLabel={formatDateRo(trip.date)}
      departsAt={trip.departsAt}
      arrivesAt={trip.arrivesAt}
      priceLabel={formatRon(fare)}
      badge={trip.label === SAMPLE_LABEL ? SAMPLE_LABEL : trip.operator}
    />,
  );
}

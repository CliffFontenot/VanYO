import { connection } from "next/server";
import { getDeparture } from "@/lib/departures";
import { formatDateRo, formatRon } from "@/lib/format";
import { BrandShareCard, OG_CONTENT_TYPE, OG_SIZE, TripShareCard, cardResponse } from "@/lib/og";
import { SAMPLE_LABEL } from "@/lib/trips";

export const alt = "Cursă Drum Bun";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const trip = await getDeparture(id);
  if (!trip) {
    return cardResponse(<BrandShareCard headline="Cursă negăsită" lede="Drum Bun" />);
  }
  return cardResponse(
    <TripShareCard
      from={trip.fromStopName}
      to={trip.toStopName}
      dateLabel={formatDateRo(trip.date)}
      departsAt={trip.departsAt}
      arrivesAt={trip.arrivesAt}
      priceLabel={formatRon(trip.priceRon)}
      badge={trip.label === SAMPLE_LABEL ? SAMPLE_LABEL : trip.operator}
    />,
  );
}

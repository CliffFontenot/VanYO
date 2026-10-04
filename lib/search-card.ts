import { cache } from "react";
import { searchDepartures } from "@/lib/departures";
import { formatDateRo, formatRon, formatTripCount } from "@/lib/format";
import { parseSearch } from "@/lib/search";
import { stopName, type StopId } from "@/lib/trips";

export type SearchCard = {
  from: StopId;
  to: StopId;
  date: string;
  fromName: string;
  toName: string;
  dateLabel: string;
  countLabel: string;
  priceLabel: string | null;
  description: string;
};

const listedTrips = cache((from: StopId, to: StopId, date: string) => searchDepartures(from, to, date));

export function loadListedTrips(from: StopId, to: StopId, date: string) {
  return listedTrips(from, to, date);
}

/** Route, date, departure count, and lowest price for a valid search. No rider names. */
export async function searchCardFor(from: string, to: string, date: string): Promise<SearchCard | null> {
  const parsed = parseSearch({ from, to, date });
  if (!parsed.ok) {
    return null;
  }
  const trips = await listedTrips(parsed.from, parsed.to, parsed.date);
  let lowest: number | null = null;
  for (const trip of trips) {
    if (lowest === null || trip.priceRon < lowest) {
      lowest = trip.priceRon;
    }
  }
  const fromName = stopName(parsed.from);
  const toName = stopName(parsed.to);
  const dateLabel = formatDateRo(parsed.date);
  const countLabel = formatTripCount(trips.length);
  const priceLabel = lowest === null ? null : `de la ${formatRon(lowest)}`;
  const description = priceLabel
    ? `${fromName} → ${toName}, ${dateLabel}. ${countLabel}. ${priceLabel}.`
    : `${fromName} → ${toName}, ${dateLabel}. ${countLabel}.`;
  return {
    from: parsed.from,
    to: parsed.to,
    date: parsed.date,
    fromName,
    toName,
    dateLabel,
    countLabel,
    priceLabel,
    description,
  };
}

import { cache } from "react";
import { searchDepartures } from "@/lib/departures";
import { formatDateRo, formatPriceRange, formatTripCount } from "@/lib/format";
import { parseSearch } from "@/lib/search";
import { searchToken } from "@/lib/trip-match";

export type SearchCard = {
  from: string;
  to: string;
  date: string;
  fromName: string;
  toName: string;
  dateLabel: string;
  countLabel: string;
  priceLabel: string | null;
  description: string;
};

const listedTrips = cache(async (from: string, to: string, date: string, fromId: string, toId: string) => {
  const parsed = await parseSearch({ from, to, date, fromId, toId });
  if (!parsed.ok) {
    return [];
  }
  return searchDepartures(parsed.from, parsed.to, parsed.date);
});

export function loadListedTrips(from: string, to: string, date: string, fromId = "", toId = "") {
  return listedTrips(from, to, date, fromId, toId);
}

/** Route, date, departure count, and lowest price for a valid search. No rider names. */
export async function searchCardFor(
  from: string,
  to: string,
  date: string,
  fromId = "",
  toId = "",
): Promise<SearchCard | null> {
  const parsed = await parseSearch({ from, to, date, fromId, toId });
  if (!parsed.ok) {
    return null;
  }
  const trips = await listedTrips(from, to, date, fromId, toId);
  const fromName = parsed.from.label;
  const toName = parsed.to.label;
  const dateLabel = formatDateRo(parsed.date);
  const countLabel = formatTripCount(trips.length);
  const priceLabel = formatPriceRange(trips.map((trip) => trip.segment?.priceRon ?? trip.priceRon));
  const description = priceLabel
    ? `${fromName} → ${toName}, ${dateLabel}. ${countLabel}. ${priceLabel}.`
    : `${fromName} → ${toName}, ${dateLabel}. ${countLabel}.`;
  return {
    from: searchToken(parsed.from),
    to: searchToken(parsed.to),
    date: parsed.date,
    fromName,
    toName,
    dateLabel,
    countLabel,
    priceLabel,
    description,
  };
}

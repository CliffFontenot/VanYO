"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { formatRon, formatSeats } from "@/lib/format";

export type SegmentQuote = {
  fromStopId: string;
  toStopId: string;
  priceRon: number;
  seatsLeft: number;
};

type SegmentChoiceValue = {
  fromStopId: string;
  toStopId: string;
  priceRon: number;
  seatsLeft: number;
  setFromStopId: (stopId: string) => void;
  setToStopId: (stopId: string) => void;
};

const SegmentChoiceContext = createContext<SegmentChoiceValue | null>(null);

export function useSegmentChoice(): SegmentChoiceValue | null {
  return useContext(SegmentChoiceContext);
}

export function SegmentChoiceProvider({
  initialFrom,
  initialTo,
  stopIds,
  quotes,
  fallbackPrice,
  fallbackSeats,
  children,
}: {
  initialFrom: string;
  initialTo: string;
  stopIds: readonly string[];
  quotes: readonly SegmentQuote[];
  fallbackPrice: number;
  fallbackSeats: number;
  children: ReactNode;
}) {
  const [fromStopId, setFrom] = useState(initialFrom);
  const [toStopId, setToStopId] = useState(initialTo);
  const order = stopIds.join("|");
  const quote = quotes.find((item) => item.fromStopId === fromStopId && item.toStopId === toStopId);
  const priceRon = quote?.priceRon ?? fallbackPrice;
  const seatsLeft = quote?.seatsLeft ?? fallbackSeats;

  const setFromStopId = useCallback(
    (stopId: string) => {
      const ids = order.split("|").filter(Boolean);
      setFrom(stopId);
      setToStopId((current) => {
        const fromIndex = ids.indexOf(stopId);
        const toIndex = ids.indexOf(current);
        if (fromIndex >= 0 && toIndex > fromIndex) {
          return current;
        }
        return ids[ids.length - 1] ?? current;
      });
    },
    [order],
  );

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("from") === fromStopId && url.searchParams.get("to") === toStopId) {
      return;
    }
    url.searchParams.set("from", fromStopId);
    url.searchParams.set("to", toStopId);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [fromStopId, toStopId]);

  const value = useMemo(
    () => ({ fromStopId, toStopId, priceRon, seatsLeft, setFromStopId, setToStopId }),
    [fromStopId, toStopId, priceRon, seatsLeft, setFromStopId],
  );

  return <SegmentChoiceContext.Provider value={value}>{children}</SegmentChoiceContext.Provider>;
}

export function SegmentPriceText() {
  const choice = useSegmentChoice();
  return formatRon(choice?.priceRon ?? 0);
}

export function SegmentSeatsText() {
  const choice = useSegmentChoice();
  return formatSeats(choice?.seatsLeft ?? 0);
}

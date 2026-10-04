/** Straight-line metres times this when osm_cache has no road for the pair. */
export const STRAIGHT_ROAD_FACTOR = 1.3;

/** A suggested fare is at least this many lei, and never above the full-trip price. */
export const SUGGESTED_MIN_RON = 5;

/** Any fare is at least this many lei, and never above the full-trip price. */
export const FARE_MIN_RON = 1;

export const FARE_WHOLE_ERROR = "Prețul trebuie să fie un număr întreg de lei.";
export const FARE_RANGE_ERROR = "Prețul este între 1 leu și prețul întregii curse.";

/**
 * Suggested fare for one stop pair.
 * Whole trip (first stop to last) is exactly `fullPriceRon`.
 * Otherwise round(full × part ÷ whole), then at least 5 lei and at most the full price.
 */
export function suggestFareRon(
  fullPriceRon: number,
  partMeters: number,
  wholeMeters: number,
  wholePair: boolean,
): number {
  if (!Number.isInteger(fullPriceRon) || fullPriceRon < FARE_MIN_RON) {
    return Math.max(0, fullPriceRon);
  }
  if (wholePair) {
    return fullPriceRon;
  }
  const floor = Math.min(SUGGESTED_MIN_RON, fullPriceRon);
  let raw = floor;
  if (wholeMeters > 0 && Number.isFinite(partMeters) && partMeters >= 0) {
    raw = Math.round((fullPriceRon * partMeters) / wholeMeters);
  }
  const raised = Math.max(raw, floor);
  return Math.min(fullPriceRon, Math.max(FARE_MIN_RON, raised));
}

/** Driver override, already checked, clamped so it cannot exceed the full price. */
export function segmentPriceRon(
  fullPriceRon: number,
  suggestedRon: number,
  overrideRon: number | null,
  wholePair: boolean,
): number {
  if (wholePair || !Number.isInteger(fullPriceRon) || fullPriceRon < FARE_MIN_RON) {
    return Math.max(0, fullPriceRon);
  }
  if (overrideRon === null || !Number.isInteger(overrideRon) || overrideRon < FARE_MIN_RON) {
    return suggestedRon;
  }
  return Math.min(fullPriceRon, overrideRon);
}

/** Empty text clears the override. A typed value must be a whole number of lei inside the range. */
export function parseFareOverride(
  raw: string,
  fullPriceRon: number,
): { ok: true; priceRon: number | null } | { ok: false; error: string } {
  const text = raw.trim();
  if (!text) {
    return { ok: true, priceRon: null };
  }
  if (!/^\d+$/.test(text)) {
    return { ok: false, error: FARE_WHOLE_ERROR };
  }
  const priceRon = Number(text);
  if (!Number.isInteger(priceRon) || priceRon < FARE_MIN_RON || priceRon > fullPriceRon) {
    return { ok: false, error: FARE_RANGE_ERROR };
  }
  return { ok: true, priceRon };
}

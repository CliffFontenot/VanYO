import { isIsoDate } from "@/lib/format";
import { resolveStopId, type StopId } from "@/lib/catalog-shared";

export type SearchErrorCode =
  | "missing"
  | "outside-corridor"
  | "same-city"
  | "bad-date";

export type ParsedSearch =
  | { ok: true; from: StopId; to: StopId; date: string }
  | {
      ok: false;
      code: SearchErrorCode;
      from: string;
      to: string;
      date: string;
    };

export function readParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

export function parseSearch(input: {
  from: string;
  to: string;
  date: string;
}): ParsedSearch {
  const from = input.from.trim();
  const to = input.to.trim();
  const date = input.date.trim();

  if (!from || !to || !date) {
    return { ok: false, code: "missing", from, to, date };
  }
  const fromStop = resolveStopId(from);
  const toStop = resolveStopId(to);
  if (!fromStop || !toStop) {
    return { ok: false, code: "outside-corridor", from, to, date };
  }
  if (fromStop === toStop) {
    return { ok: false, code: "same-city", from, to, date };
  }
  if (!isIsoDate(date)) {
    return { ok: false, code: "bad-date", from, to, date };
  }
  return { ok: true, from: fromStop, to: toStop, date };
}

import type { TripStatus } from "@/lib/trip-status";

const PILL_CLASS: Record<TripStatus["code"], string> = {
  "on-time": "bg-pine/10 text-pine",
  delayed: "bg-gold/20 text-pine-deep",
  cancelled: "bg-danger/10 text-danger",
};

export function StatusPill({ status }: { status: TripStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold tracking-wide ${PILL_CLASS[status.code]}`}
    >
      {status.label}
    </span>
  );
}

import { OPERATOR_LABEL, SAMPLE_LABEL, type TripLabel } from "@/lib/trips";

export function SampleBadge({ label = SAMPLE_LABEL }: { label?: TripLabel }) {
  const tone =
    label === OPERATOR_LABEL ? "bg-pine/10 text-pine" : "bg-gold/15 text-pine-deep";

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold tracking-wider ${tone}`}
    >
      {label}
    </span>
  );
}

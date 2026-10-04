import { OPERATOR_LABEL, SAMPLE_LABEL, type TripLabel } from "@/lib/trips";

export function SampleBadge({ label = SAMPLE_LABEL }: { label?: TripLabel }) {
  const tone =
    label === OPERATOR_LABEL ? "bg-brand/10 text-brand" : "bg-accent/30 text-ink";

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold tracking-wider ${tone}`}
    >
      {label}
    </span>
  );
}

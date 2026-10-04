import { RUN_LABEL, type RunCode } from "@/lib/run";

export function RunLabel({ code }: { code: RunCode | null }) {
  if (!code) {
    return null;
  }

  return (
    <span className="inline-flex items-center rounded-full border border-brand px-2 py-0.5 text-xs font-bold tracking-wide text-brand">
      {RUN_LABEL[code]}
    </span>
  );
}

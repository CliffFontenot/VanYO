import { TestBadge, TestModeBadge } from "@/components/test-badge";
import { formatDateTimeRo, formatRon } from "@/lib/format";
import type { ShownPaymentStatus } from "@/lib/test-payment";

export function TestPaymentLine({
  statusLabel,
  amountRon,
  paidAt,
  stripeTestMode = false,
}: {
  statusLabel: ShownPaymentStatus;
  amountRon: number | null;
  paidAt: string | null;
  stripeTestMode?: boolean;
}) {
  const amount = amountRon === null ? null : formatRon(amountRon);

  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <TestBadge />
      {stripeTestMode ? <TestModeBadge /> : null}
      <span>
        {statusLabel}
        {amount ? ` · ${amount}` : ""}
      </span>
      {paidAt ? <span className="text-muted">{formatDateTimeRo(paidAt)}</span> : null}
    </p>
  );
}

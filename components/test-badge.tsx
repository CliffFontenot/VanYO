import { TEST_PAYMENT_LABEL } from "@/lib/test-payment";

export function TestBadge() {
  return (
    <span className="inline-flex items-center rounded-full bg-gold/15 px-2 py-0.5 text-xs font-bold tracking-wider text-pine-deep">
      {TEST_PAYMENT_LABEL}
    </span>
  );
}

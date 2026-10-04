import { STRIPE_TEST_MODE_LABEL, TEST_PAYMENT_LABEL } from "@/lib/test-payment";

const badgeClassName =
  "inline-flex items-center rounded-full bg-accent/30 px-2 py-0.5 text-xs font-bold tracking-wider text-ink";

export function TestBadge() {
  return <span className={badgeClassName}>{TEST_PAYMENT_LABEL}</span>;
}

export function TestModeBadge() {
  return <span className={badgeClassName}>{STRIPE_TEST_MODE_LABEL}</span>;
}

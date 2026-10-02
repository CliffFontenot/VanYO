import type Stripe from "stripe";
import type { PaymentSubject } from "@/lib/test-payment";

export type CheckoutDraft = {
  paymentId: string;
  subject: PaymentSubject;
  subjectId: string;
  tripId: string;
  date: string;
  amountRon: number;
  headcount: number;
  productName: string;
  successUrl: string;
  cancelUrl: string;
};

/** Hosted Checkout params. The amount is the server draft, in bani. No Connect fields. */
export function checkoutSessionCreateParams(
  draft: CheckoutDraft,
): Stripe.Checkout.SessionCreateParams {
  return {
    mode: "payment",
    locale: "ro",
    success_url: draft.successUrl,
    cancel_url: draft.cancelUrl,
    client_reference_id: draft.paymentId,
    adaptive_pricing: { enabled: false },
    automatic_tax: { enabled: false },
    allow_promotion_codes: false,
    allowed_payment_method_types: ["card"],
    currency: "ron",
    metadata: {
      label: "TEST",
      paymentId: draft.paymentId,
      subject: draft.subject,
      subjectId: draft.subjectId,
      tripId: draft.tripId,
      date: draft.date,
      headcount: String(draft.headcount),
      amountRon: String(draft.amountRon),
    },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "ron",
          unit_amount: draft.amountRon * 100,
          product_data: {
            name: draft.productName,
          },
        },
      },
    ],
  };
}

export function stripeSuccessUrl(origin: string): string {
  return `${origin}/pay/return?session_id={CHECKOUT_SESSION_ID}`;
}

export function safeReturnPath(path: string): boolean {
  return path.startsWith("/") && !path.startsWith("//") && !/[\s\\]/.test(path);
}

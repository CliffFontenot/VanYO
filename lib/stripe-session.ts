import type Stripe from "stripe";
import { paymentFeeBani } from "@/lib/booking-fee";
import type { PaymentSubject } from "@/lib/test-payment";

export type CheckoutDraft = {
  paymentId: string;
  subject: PaymentSubject;
  subjectId: string;
  tripId: string;
  date: string;
  /** Ticket fare, whole RON. */
  amountRon: number;
  /** Booking fee in bani, already computed by the server. */
  feeBani: number;
  headcount: number;
  productName: string;
  successUrl: string;
  cancelUrl: string;
};

/** Hosted Checkout params. Fare and fee are separate line items. No Connect fields. */
export function checkoutSessionCreateParams(
  draft: CheckoutDraft,
): Stripe.Checkout.SessionCreateParams {
  const fareBani = draft.amountRon * 100;
  const fee = feeLine(draft.feeBani, draft.headcount);
  const totalBani = fareBani + draft.feeBani;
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
      feeBani: String(draft.feeBani),
      totalBani: String(totalBani),
    },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "ron",
          unit_amount: fareBani,
          product_data: {
            name: ticketLineName(draft.headcount),
            description: draft.productName,
          },
        },
      },
      {
        quantity: fee.quantity,
        price_data: {
          currency: "ron",
          unit_amount: fee.unitAmount,
          product_data: {
            name: "Taxă de rezervare VanYO",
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

/** The fee Stripe must charge for this draft. Rejects a fee that is not the schedule. */
export function draftFeeBani(amountRon: number, headcount: number, feeBani: number | null): number | null {
  const scheduled = paymentFeeBani(amountRon, headcount);
  if (feeBani !== scheduled) {
    return null;
  }
  return scheduled;
}

function ticketLineName(seats: number): string {
  if (seats === 1) {
    return "Tarif bilet (× 1 loc)";
  }
  return `Tarif bilet (× ${seats} locuri)`;
}

function feeLine(feeBani: number, seats: number): { quantity: number; unitAmount: number } {
  if (seats > 1 && feeBani % seats === 0) {
    return { quantity: seats, unitAmount: feeBani / seats };
  }
  return { quantity: 1, unitAmount: feeBani };
}

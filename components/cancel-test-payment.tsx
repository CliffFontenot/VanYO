"use client";

import { useActionState } from "react";
import { cancelTestPayment, type CancelPaymentState } from "@/app/drive/actions";

const initialState: CancelPaymentState = { error: null };

export function CancelTestPaymentButton({
  tripId,
  paymentId,
}: {
  tripId: string;
  paymentId: string;
}) {
  const [state, formAction, pending] = useActionState(cancelTestPayment, initialState);

  return (
    <form action={formAction} className="mt-2">
      <input type="hidden" name="tripId" value={tripId} />
      <input type="hidden" name="paymentId" value={paymentId} />
      {state.error ? (
        <p role="alert" className="mb-2 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="h-10 rounded-xl border border-line bg-paper px-3 text-sm font-semibold text-brand disabled:opacity-60"
      >
        {pending ? "Se salvează…" : "Marchează Anulat"}
      </button>
    </form>
  );
}

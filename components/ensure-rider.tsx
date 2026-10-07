"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { rememberRider } from "@/app/calatorii/actions";

/** Keeps the device cookie, and claims a receipt that has no device yet. */
export function EnsureRider({
  paymentId,
  refreshOnCreate = false,
}: {
  paymentId?: string;
  refreshOnCreate?: boolean;
}) {
  const router = useRouter();
  useEffect(() => {
    let cancel = false;
    void rememberRider(paymentId).then((result) => {
      if (!cancel && refreshOnCreate && result.created) {
        router.refresh();
      }
    });
    return () => {
      cancel = true;
    };
  }, [paymentId, refreshOnCreate, router]);
  return null;
}

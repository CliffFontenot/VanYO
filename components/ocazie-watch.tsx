"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const REFRESH_MS = 2000;

export function OcasieWatch({ active }: { active: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (!active) {
      return;
    }

    const pull = () => {
      router.refresh();
    };
    const poll = window.setInterval(pull, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        pull();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, router]);

  return null;
}

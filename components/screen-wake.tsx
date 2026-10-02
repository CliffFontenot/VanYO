"use client";

import { useEffect, useState } from "react";

const AWAKE = "Ecranul rămâne aprins";
const REFUSED = "Browserul a refuzat să țină ecranul aprins.";

export function ScreenWake({ active }: { active: boolean }) {
  const line = useScreenWakeLock(active);
  if (!active || !line) {
    return null;
  }
  if (line === AWAKE) {
    return (
      <p role="status" className="mt-4 text-sm leading-6 text-muted">
        {line}
      </p>
    );
  }
  return (
    <p role="alert" className="mt-4 text-sm font-medium text-danger">
      {line}
    </p>
  );
}

function useScreenWakeLock(active: boolean): string | null {
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    if (!active) {
      return;
    }

    let stopped = false;
    let pending = false;
    let sentinel: WakeLockSentinel | null = null;

    async function acquire() {
      if (stopped || pending || sentinel || document.visibilityState !== "visible") {
        return;
      }
      if (!("wakeLock" in navigator) || !navigator.wakeLock) {
        setLine(REFUSED);
        return;
      }
      pending = true;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (stopped) {
          await next.release().catch(() => undefined);
          return;
        }
        sentinel = next;
        setLine(AWAKE);
        next.addEventListener("release", () => {
          if (sentinel === next) {
            sentinel = null;
          }
          if (!stopped && document.visibilityState === "visible") {
            window.setTimeout(() => {
              void acquire();
            }, 1_000);
          }
        });
      } catch {
        if (!stopped) {
          setLine(REFUSED);
        }
      } finally {
        pending = false;
      }
    }

    function onVisible() {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    }

    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);

    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
      const held = sentinel;
      sentinel = null;
      void held?.release().catch(() => undefined);
    };
  }, [active]);

  return active ? line : null;
}

"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { PhoneTracking } from "@/components/phone-tracker";
import { GPS_RECORDED_FUTURE_MS, GPS_RECORDED_PAST_MS } from "@/lib/phone-position";
import type { RunCode } from "@/lib/run";

const SAVE_ERROR = "Nu am putut salva starea cursei.";

export function RunToggle({
  tripId,
  runCode,
  onRunCode,
  tracking,
}: {
  tripId: string;
  runCode: RunCode | null;
  onRunCode: (code: RunCode) => void;
  tracking: PhoneTracking;
}) {
  const router = useRouter();
  const busyRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const online = runCode === "in-progress";

  async function goOnline() {
    const decision = await tracking.requestTracking();
    if (!decision.ok) {
      return;
    }
    const response = await postRun(
      `/api/trips/${encodeURIComponent(tripId)}/online`,
      gpsBody(decision.fix),
    );
    if (!response.ok) {
      tracking.stopTracking();
      setRunError(response.error);
      return;
    }
    onRunCode("in-progress");
    router.refresh();
  }

  async function goOffline() {
    const response = await postRun(`/api/trips/${encodeURIComponent(tripId)}/offline`, {});
    if (!response.ok) {
      setRunError(response.error);
      return;
    }
    onRunCode("finished");
    router.refresh();
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        disabled={pending}
        aria-busy={pending}
        onClick={() => {
          if (busyRef.current) {
            return;
          }
          busyRef.current = true;
          setPending(true);
          setRunError(null);
          const task = online ? goOffline() : goOnline();
          void task.finally(() => {
            busyRef.current = false;
            setPending(false);
          });
        }}
        className={
          online
            ? "inline-flex h-16 w-full items-center justify-center rounded-2xl bg-danger px-4 text-lg font-semibold text-white disabled:opacity-60"
            : "inline-flex h-16 w-full items-center justify-center rounded-2xl bg-brand px-4 text-lg font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
        }
      >
        {online ? "Oprește cursa" : "Pornește cursa"}
      </button>
      {pending ? (
        <p role="status" className="mt-3 text-sm text-muted">
          Se salvează…
        </p>
      ) : null}
      {runError ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {runError}
        </p>
      ) : null}
    </div>
  );
}

function gpsBody(
  fix: { latitude: number; longitude: number; recordedAt: string } | null,
): { lat?: number; lng?: number; recordedAt?: string } {
  if (!fix) {
    return {};
  }
  const recorded = Date.parse(fix.recordedAt);
  const now = Date.now();
  if (
    !Number.isFinite(recorded) ||
    recorded - now > GPS_RECORDED_FUTURE_MS ||
    now - recorded > GPS_RECORDED_PAST_MS
  ) {
    return {};
  }
  return { lat: fix.latitude, lng: fix.longitude, recordedAt: fix.recordedAt };
}

async function postRun(
  url: string,
  body: { lat?: number; lng?: number; recordedAt?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify(body),
    });
    if (response.ok) {
      return { ok: true };
    }
    return { ok: false, error: await readRunError(response) };
  } catch {
    return { ok: false, error: SAVE_ERROR };
  }
}

async function readRunError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && typeof body.error === "string" && body.error.length > 0 && body.error.length < 200) {
      return body.error;
    }
  } catch {
    // The status line below covers a non-JSON failure.
  }
  return SAVE_ERROR;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

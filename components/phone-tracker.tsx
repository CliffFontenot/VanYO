"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { savePhonePosition } from "@/app/drive/actions";
import { POSITION_INTERVAL_MS, POSITION_NOT_RUNNING_ERROR } from "@/lib/phone-position";

const GEO_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 5_000,
  timeout: 12_000,
};

type PhonePermission = "unknown" | "granted" | "denied" | "unavailable";

export type PhoneTracking = {
  active: boolean;
  permission: PhonePermission;
  saveError: string | null;
  lastSentAt: string | null;
  beginTracking: () => void;
};

export function usePhoneTracking(tripId: string, active: boolean): PhoneTracking {
  const [permission, setPermission] = useState<PhonePermission>("unknown");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [trackedActive, setTrackedActive] = useState(active);
  if (active !== trackedActive) {
    setTrackedActive(active);
    setLastSentAt(null);
  }
  const activeRef = useRef(active);
  const holdRef = useRef(false);
  const stoppedRef = useRef(false);
  const deniedRef = useRef(false);
  const tripIdRef = useRef(tripId);
  const requestLock = useRef(false);

  useEffect(() => {
    activeRef.current = active;
    tripIdRef.current = tripId;
  }, [active, tripId]);

  useEffect(() => {
    stoppedRef.current = false;
    return () => {
      stoppedRef.current = true;
      holdRef.current = false;
    };
  }, []);

  const persist = useCallback(async (latitude: number, longitude: number) => {
    for (let attempt = 0; attempt < 15; attempt += 1) {
      if (stoppedRef.current || (!activeRef.current && !holdRef.current)) {
        return;
      }
      const result = await savePhonePosition(tripIdRef.current, latitude, longitude);
      if (stoppedRef.current || (!activeRef.current && !holdRef.current)) {
        return;
      }
      if (!result.error) {
        setSaveError(null);
        if (result.recordedAt) {
          setLastSentAt(result.recordedAt);
        }
        return;
      }
      if (result.error !== POSITION_NOT_RUNNING_ERROR) {
        setSaveError(result.error);
        return;
      }
      await new Promise((resolve) => {
        window.setTimeout(resolve, 400);
      });
    }
  }, []);

  const readAndSend = useCallback(() => {
    if (stoppedRef.current) {
      return;
    }
    if (deniedRef.current) {
      return;
    }
    if (window.isSecureContext === false) {
      setSaveError("Locația cere HTTPS. Pe Wi-Fi, browserul refuză HTTP.");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPermission("unavailable");
      return;
    }
    if (requestLock.current) {
      return;
    }
    requestLock.current = true;
    const unlock = window.setTimeout(() => {
      requestLock.current = false;
    }, GEO_OPTIONS.timeout ?? 12_000);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        window.clearTimeout(unlock);
        requestLock.current = false;
        if (stoppedRef.current) {
          return;
        }
        deniedRef.current = false;
        setPermission("granted");
        if (!activeRef.current && !holdRef.current) {
          return;
        }
        void persist(position.coords.latitude, position.coords.longitude);
      },
      (error) => {
        window.clearTimeout(unlock);
        requestLock.current = false;
        if (stoppedRef.current || (!activeRef.current && !holdRef.current)) {
          return;
        }
        if (error.code === error.PERMISSION_DENIED) {
          deniedRef.current = true;
          setPermission("denied");
          return;
        }
        setPermission("unavailable");
      },
      GEO_OPTIONS,
    );
  }, [persist]);

  const beginTracking = useCallback(() => {
    holdRef.current = true;
    deniedRef.current = false;
    setSaveError(null);
    readAndSend();
  }, [readAndSend]);

  useEffect(() => {
    if (!active) {
      holdRef.current = false;
      return;
    }

    holdRef.current = true;
    const sendIfVisible = () => {
      if (document.visibilityState === "hidden") {
        return;
      }
      readAndSend();
    };
    const kick = window.setTimeout(sendIfVisible, 0);
    const interval = window.setInterval(sendIfVisible, POSITION_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        readAndSend();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);

    return () => {
      holdRef.current = false;
      window.clearTimeout(kick);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [active, readAndSend]);

  return { active, permission, saveError, lastSentAt, beginTracking };
}

const noteClassName =
  "mt-4 rounded-2xl border border-dashed border-line bg-card px-4 py-3 text-sm leading-6";

export function PhoneTrackingNote({ tracking }: { tracking: PhoneTracking }) {
  if (!tracking.active) {
    return null;
  }
  if (tracking.permission === "denied") {
    return (
      <p role="alert" className={noteClassName}>
        Permisiunea pentru locație a fost refuzată. Linkul Locație live rămâne disponibil.
      </p>
    );
  }
  if (tracking.permission === "unavailable") {
    return (
      <p role="alert" className={noteClassName}>
        Locația telefonului nu este disponibilă. Linkul Locație live rămâne disponibil.
      </p>
    );
  }
  if (tracking.saveError) {
    return (
      <p role="alert" className="mt-4 text-sm font-medium text-danger">
        {tracking.saveError}
      </p>
    );
  }
  if (tracking.permission === "granted") {
    return (
      <p role="status" className="mt-4 text-sm leading-6 text-muted">
        Se trimite locația telefonului la fiecare 15 secunde.
      </p>
    );
  }
  return (
    <p role="status" className="mt-4 text-sm leading-6 text-muted">
      Se cere permisiunea pentru locația telefonului.
    </p>
  );
}

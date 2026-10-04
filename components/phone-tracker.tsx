"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { savePhonePosition } from "@/app/drive/actions";
import {
  POSITION_INTERVAL_MS,
  POSITION_MOVE_METERS,
  POSITION_NOT_RUNNING_ERROR,
  distanceMeters,
} from "@/lib/phone-position";

/**
 * watchPosition keeps the GPS on and reports each new fix.
 * maximumAge 0 forbids cached fixes; repeated getCurrentPosition calls on iOS
 * often returned the same stale or coarse point, so the dot did not move.
 */
const GEO_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 20_000,
};

/** If the watch has been silent this long, restart it to force a fresh fix. */
const WATCH_STALE_MS = 45_000;
/** Never send two moves closer together than this. */
const MIN_SEND_GAP_MS = 3_000;

const HTTPS_ERROR = "Locația cere HTTPS. Pe Wi-Fi, browserul refuză HTTP.";

type PhonePermission = "unknown" | "granted" | "denied" | "unavailable";

type Fix = { latitude: number; longitude: number; takenAt: number };
type SentFix = { latitude: number; longitude: number; sentAt: number };

export type PhonePoint = { latitude: number; longitude: number };

export type TrackingDecision =
  | { ok: true; fix: { latitude: number; longitude: number; recordedAt: string } | null }
  | { ok: false; reason: "denied" | "unavailable" };

export type PhoneTracking = {
  active: boolean;
  permission: PhonePermission;
  saveError: string | null;
  lastSentAt: string | null;
  /** Latest fix from watchPosition, on this phone only. */
  localFix: PhonePoint | null;
  /** Latest fix the server accepted. */
  lastSent: PhonePoint | null;
  sentCount: number;
  /** Straight-line distance from the first sent fix to the latest one. */
  movedMeters: number;
  beginTracking: () => void;
  /** User-gesture start. Resolves denied without marking the trip online. */
  requestTracking: () => Promise<TrackingDecision>;
  stopTracking: () => void;
};

type SessionStats = { first: PhonePoint | null; last: PhonePoint | null; count: number };
const EMPTY_SESSION: SessionStats = { first: null, last: null, count: 0 };

export function usePhoneTracking(tripId: string, active: boolean): PhoneTracking {
  const [permission, setPermission] = useState<PhonePermission>("unknown");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [localFix, setLocalFix] = useState<PhonePoint | null>(null);
  const [session, setSession] = useState<SessionStats>(EMPTY_SESSION);
  const [trackedActive, setTrackedActive] = useState(active);
  if (active !== trackedActive) {
    setTrackedActive(active);
    setLastSentAt(null);
    setSession(EMPTY_SESSION);
  }
  const activeRef = useRef(active);
  const holdRef = useRef(false);
  const stoppedRef = useRef(false);
  const deniedRef = useRef(false);
  const tripIdRef = useRef(tripId);
  const watchIdRef = useRef<number | null>(null);
  const latestRef = useRef<Fix | null>(null);
  const sentRef = useRef<SentFix | null>(null);
  const sendingRef = useRef(false);
  const decisionRef = useRef<((result: TrackingDecision) => void) | null>(null);
  const decisionTimerRef = useRef<number | null>(null);
  const pendingRequestRef = useRef<Promise<TrackingDecision> | null>(null);

  const settleDecision = useCallback((result: TrackingDecision) => {
    if (decisionTimerRef.current !== null) {
      window.clearTimeout(decisionTimerRef.current);
      decisionTimerRef.current = null;
    }
    const decide = decisionRef.current;
    decisionRef.current = null;
    decide?.(result);
  }, []);

  useEffect(() => {
    activeRef.current = active;
    tripIdRef.current = tripId;
  }, [active, tripId]);

  const stopWatch = useCallback(() => {
    const id = watchIdRef.current;
    watchIdRef.current = null;
    if (id !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(id);
    }
  }, []);

  useEffect(() => {
    stoppedRef.current = false;
    return () => {
      stoppedRef.current = true;
      holdRef.current = false;
      stopWatch();
      settleDecision({ ok: false, reason: "unavailable" });
    };
  }, [settleDecision, stopWatch]);

  const persist = useCallback(async (fix: Fix) => {
    if (sendingRef.current) {
      return;
    }
    sendingRef.current = true;
    try {
      for (let attempt = 0; attempt < 15; attempt += 1) {
        if (stoppedRef.current || (!activeRef.current && !holdRef.current)) {
          return;
        }
        const result = await savePhonePosition(tripIdRef.current, fix.latitude, fix.longitude);
        if (stoppedRef.current || (!activeRef.current && !holdRef.current)) {
          return;
        }
        if (!result.error) {
          sentRef.current = { latitude: fix.latitude, longitude: fix.longitude, sentAt: Date.now() };
          const point = { latitude: fix.latitude, longitude: fix.longitude };
          setSession((previous) => ({
            first: previous.first ?? point,
            last: point,
            count: previous.count + 1,
          }));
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
    } catch {
      // A dropped request (weak signal, tunnel blip) is retried on the next tick.
    } finally {
      sendingRef.current = false;
    }
  }, []);

  /** "fix": a new GPS point arrived. "tick": the 15-second heartbeat. */
  const sendLatest = useCallback(
    (reason: "fix" | "tick") => {
      const fix = latestRef.current;
      if (!fix || stoppedRef.current || (!activeRef.current && !holdRef.current)) {
        return;
      }
      const sent = sentRef.current;
      const now = Date.now();
      if (sent) {
        const waited = now - sent.sentAt;
        if (reason === "fix") {
          if (waited < MIN_SEND_GAP_MS) {
            return;
          }
          if (distanceMeters(sent, fix) < POSITION_MOVE_METERS && waited < POSITION_INTERVAL_MS) {
            return;
          }
        } else if (waited < POSITION_INTERVAL_MS - 1_000) {
          return;
        }
      }
      void persist(fix);
    },
    [persist],
  );

  const resolvePendingWatchError = useCallback(() => {
    void (async () => {
      if (!decisionRef.current) {
        return;
      }
      let state: PermissionState | "unknown" = "unknown";
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({ name: "geolocation" });
          state = status.state;
        }
      } catch {
        state = "unknown";
      }
      if (!decisionRef.current || stoppedRef.current) {
        return;
      }
      if (state === "denied") {
        deniedRef.current = true;
        holdRef.current = false;
        setPermission("denied");
        stopWatch();
        settleDecision({ ok: false, reason: "denied" });
        return;
      }
      if (state === "prompt") {
        holdRef.current = false;
        stopWatch();
        setPermission("unavailable");
        settleDecision({ ok: false, reason: "unavailable" });
        return;
      }
      settleDecision({ ok: true, fix: null });
    })();
  }, [settleDecision, stopWatch]);

  const startWatch = useCallback(() => {
    if (stoppedRef.current || deniedRef.current || watchIdRef.current !== null) {
      return;
    }
    if (window.isSecureContext === false) {
      setSaveError(HTTPS_ERROR);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPermission("unavailable");
      return;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        if (stoppedRef.current) {
          return;
        }
        setPermission("granted");
        latestRef.current = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          takenAt: Date.now(),
        };
        setLocalFix({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        sendLatest("fix");
        settleDecision({
          ok: true,
          fix: {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            recordedAt: new Date().toISOString(),
          },
        });
      },
      (error) => {
        if (stoppedRef.current) {
          return;
        }
        if (error.code === error.PERMISSION_DENIED) {
          deniedRef.current = true;
          holdRef.current = false;
          setPermission("denied");
          stopWatch();
          settleDecision({ ok: false, reason: "denied" });
          return;
        }
        // Timeouts and lost signal are temporary once a trip is already online.
        if (!decisionRef.current) {
          if (!latestRef.current) {
            setPermission("unavailable");
          }
          return;
        }
        resolvePendingWatchError();
      },
      GEO_OPTIONS,
    );
  }, [resolvePendingWatchError, sendLatest, settleDecision, stopWatch]);

  const beginTracking = useCallback(() => {
    holdRef.current = true;
    deniedRef.current = false;
    setSaveError(null);
    startWatch();
  }, [startWatch]);

  const stopTracking = useCallback(() => {
    holdRef.current = false;
    if (decisionTimerRef.current !== null) {
      window.clearTimeout(decisionTimerRef.current);
      decisionTimerRef.current = null;
    }
    const pending = decisionRef.current;
    decisionRef.current = null;
    pending?.({ ok: false, reason: "unavailable" });
    stopWatch();
  }, [stopWatch]);

  const requestTracking = useCallback((): Promise<TrackingDecision> => {
    if (pendingRequestRef.current) {
      return pendingRequestRef.current;
    }
    const promise = new Promise<TrackingDecision>((resolve) => {
      holdRef.current = true;
      deniedRef.current = false;
      setSaveError(null);

      if (typeof window === "undefined") {
        holdRef.current = false;
        resolve({ ok: false, reason: "unavailable" });
        return;
      }
      if (window.isSecureContext === false) {
        holdRef.current = false;
        setSaveError(HTTPS_ERROR);
        resolve({ ok: false, reason: "unavailable" });
        return;
      }
      if (!navigator.geolocation) {
        holdRef.current = false;
        setPermission("unavailable");
        resolve({ ok: false, reason: "unavailable" });
        return;
      }

      const existing = latestRef.current;
      if (existing) {
        startWatch();
        resolve({
          ok: true,
          fix: {
            latitude: existing.latitude,
            longitude: existing.longitude,
            recordedAt: new Date(existing.takenAt).toISOString(),
          },
        });
        return;
      }

      decisionRef.current = resolve;
      decisionTimerRef.current = window.setTimeout(() => {
        if (!decisionRef.current) {
          return;
        }
        holdRef.current = false;
        stopWatch();
        setPermission((current) => (current === "granted" ? current : "unavailable"));
        settleDecision({ ok: false, reason: "unavailable" });
      }, 45_000);
      startWatch();
    }).finally(() => {
      pendingRequestRef.current = null;
    });
    pendingRequestRef.current = promise;
    return promise;
  }, [settleDecision, startWatch, stopWatch]);

  useEffect(() => {
    if (!active) {
      holdRef.current = false;
      stopWatch();
      return;
    }

    holdRef.current = true;
    const tick = () => {
      if (document.visibilityState === "hidden") {
        return;
      }
      const latest = latestRef.current;
      if (watchIdRef.current !== null && latest && Date.now() - latest.takenAt > WATCH_STALE_MS) {
        // Standing still is fine, but a silent watch can also mean iOS paused it.
        stopWatch();
      }
      startWatch();
      sendLatest("tick");
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        tick();
      } else {
        // Browsers pause GPS in the background. Start a fresh watch when the page is back.
        stopWatch();
      }
    };
    const kick = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, POSITION_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onVisibility);

    return () => {
      holdRef.current = false;
      window.clearTimeout(kick);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onVisibility);
      stopWatch();
    };
  }, [active, sendLatest, startWatch, stopWatch]);

  const movedMeters =
    session.first && session.last ? Math.round(distanceMeters(session.first, session.last)) : 0;

  return {
    active,
    permission,
    saveError,
    lastSentAt,
    localFix: active ? localFix : null,
    lastSent: active ? session.last : null,
    sentCount: active ? session.count : 0,
    movedMeters: active ? movedMeters : 0,
    beginTracking,
    requestTracking,
    stopTracking,
  };
}

const noteClassName =
  "mt-4 rounded-2xl border border-dashed border-line bg-card px-4 py-3 text-sm leading-6";

/** A tap gives iOS a user gesture, which makes the location prompt appear reliably. */
function StartGpsButton({ tracking }: { tracking: PhoneTracking }) {
  return (
    <button
      type="button"
      onClick={tracking.beginTracking}
      className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand px-3 text-base font-semibold text-white hover:bg-brand-deep"
    >
      Pornește GPS-ul
    </button>
  );
}

export function PhoneTrackingNote({ tracking }: { tracking: PhoneTracking }) {
  if (tracking.permission === "denied") {
    return (
      <div role="alert" className={noteClassName}>
        <p>
          Permisiunea pentru locație a fost refuzată. Pe iPhone: Setări › Confidențialitate ›
          Localizare › Safari/Chrome › „Când folosesc aplicația”, apoi reîncarcă pagina. Linkul
          Locație live rămâne disponibil.
        </p>
        <StartGpsButton tracking={tracking} />
      </div>
    );
  }
  if (tracking.permission === "unavailable") {
    return (
      <div role="alert" className={noteClassName}>
        <p>Locația telefonului nu este disponibilă. Linkul Locație live rămâne disponibil.</p>
        <StartGpsButton tracking={tracking} />
      </div>
    );
  }
  if (!tracking.active) {
    if (tracking.saveError) {
      return (
        <p role="alert" className="mt-4 text-sm font-medium text-danger">
          {tracking.saveError}
        </p>
      );
    }
    return null;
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
    <div role="status" className={noteClassName}>
      <p>Se cere permisiunea pentru locația telefonului. Dacă nu apare nicio întrebare, apasă:</p>
      <StartGpsButton tracking={tracking} />
    </div>
  );
}

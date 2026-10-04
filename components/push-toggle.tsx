"use client";

import { useEffect, useState } from "react";
import { BRAND_NAME } from "@/lib/brand";

const IPHONE_HINT = `Pe iPhone: Partajează → Adaugă pe ecranul principal, apoi deschide ${BRAND_NAME} de pe ecran și activează notificările.`;

type PushToggleProps = {
  mode: "driver" | "rider";
  publicKey: string | null;
  localityId?: string;
  detail?: string;
};

export function PushToggle({ mode, publicKey, localityId, detail }: PushToggleProps) {
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState(false);
  const [hint, setHint] = useState(false);
  const [on, setOn] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!publicKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const push = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      setHint(ios && (!standalone || !push));
      setAvailable(push && (!ios || standalone));
      setReady(true);
      if (!push || (ios && !standalone)) {
        return;
      }
      navigator.serviceWorker
        .register("/sw.js")
        .then((registration) => registration.pushManager.getSubscription())
        .then((subscription) => {
          setOn(Boolean(subscription));
        })
        .catch(() => {
          setOn(false);
        });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [publicKey]);

  if (!publicKey || !ready) {
    return null;
  }

  async function toggle() {
    if (!publicKey || pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      const current = await registration.pushManager.getSubscription();
      if (current) {
        const endpoint = current.endpoint;
        await current.unsubscribe();
        await fetch("/api/push/unsubscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ endpoint, role: mode }),
        });
        setOn(false);
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setError("Notificările sunt blocate în browser.");
        return;
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          role: mode,
          localityId: mode === "rider" ? localityId : undefined,
          subscription: subscription.toJSON(),
        }),
      });
      if (!response.ok) {
        await subscription.unsubscribe();
        setError("Nu am putut activa notificările.");
        return;
      }
      setOn(true);
    } catch {
      setError("Nu am putut activa notificările.");
    } finally {
      setPending(false);
    }
  }

  const label = on
    ? "Oprește notificările"
    : mode === "driver"
      ? "Primește notificări"
      : "Anunță-mă prin notificare";

  return (
    <div className="mt-4">
      {detail ? <p className="text-sm font-semibold break-words">{detail}</p> : null}
      {available ? (
        <button
          type="button"
          onClick={toggle}
          disabled={pending}
          className="mt-2 h-12 w-full rounded-xl border border-brand bg-card text-base font-semibold text-brand hover:bg-brand hover:text-white disabled:opacity-60"
        >
          {pending ? "Se salvează…" : label}
        </button>
      ) : null}
      {hint ? <p className="mt-2 text-sm leading-6 text-muted">{IPHONE_HINT}</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function urlBase64ToUint8Array(value: string): Uint8Array {
  const padded = `${value.replace(/-/g, "+").replace(/_/g, "/")}${"=".repeat((4 - (value.length % 4)) % 4)}`;
  const raw = window.atob(padded);
  const out = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    out[index] = raw.charCodeAt(index);
  }
  return out;
}

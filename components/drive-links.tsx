"use client";

import { useState } from "react";

const primaryButtonClassName =
  "inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand px-3 text-base font-semibold text-white hover:bg-brand-deep";
const secondaryButtonClassName =
  "inline-flex h-12 w-full items-center justify-center rounded-xl border border-line bg-paper px-3 text-base font-semibold text-brand";

export function DriveLinks({ riderUrl, driveUrl }: { riderUrl: string; driveUrl: string }) {
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  async function copy(url: string, label: string) {
    const ok = await copyText(url);
    setNotice(
      ok
        ? { text: `${label} a fost copiat.`, ok: true }
        : { text: "Linkul nu a putut fi copiat.", ok: false },
    );
  }

  return (
    <section className="mt-6 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Linkuri</h2>
      <p className="mt-3 text-sm leading-6 text-muted">
        Aceleași adrese merg pe un telefon din aceeași rețea Wi-Fi.
      </p>
      <div className="mt-4">
        <button
          type="button"
          onClick={() => {
            void copy(riderUrl, "Linkul pentru călători");
          }}
          className={primaryButtonClassName}
        >
          Copiază linkul pentru călători
        </button>
        <p className="mt-2 text-sm leading-6 break-all">
          Pagina cursei, fără GPS: {riderUrl}
        </p>
      </div>
      <div className="mt-4">
        <button
          type="button"
          onClick={() => {
            void copy(driveUrl, "Linkul pentru șofer");
          }}
          className={secondaryButtonClassName}
        >
          Copiază linkul pentru șofer
        </button>
        <p className="mt-2 text-sm leading-6 break-all">
          Deschide-l pe telefonul șoferului. De aici pleacă GPS-ul: {driveUrl}
        </p>
      </div>
      {notice ? (
        <p
          role={notice.ok ? "status" : "alert"}
          className={
            notice.ok
              ? "mt-3 text-sm font-semibold text-brand"
              : "mt-3 text-sm font-medium text-danger"
          }
        >
          {notice.text}
        </p>
      ) : null}
    </section>
  );
}

async function copyText(value: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Insecure Wi-Fi pages cannot use the async clipboard. Fall through.
    }
  }

  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.top = "0";
  field.style.left = "0";
  field.style.fontSize = "16px";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.focus();
  field.select();
  field.setSelectionRange(0, field.value.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  field.remove();
  return ok;
}

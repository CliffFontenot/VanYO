"use client";

import Image from "next/image";
import { useState } from "react";
import { PrintButton } from "@/components/print-button";
import { BRAND_NAME } from "@/lib/brand";

export type StickerView = {
  key: string;
  directionLabel: string;
  fromName: string;
  toName: string;
  departures: { time: string; days: string }[];
  priceLabel: string;
  plate: string;
  qrSvg: string;
};

const PAGE_A6 = "@page { size: 105mm 148mm; margin: 6mm; }";
const PAGE_A5 = "@page { size: 148mm 210mm; margin: 8mm; }";

export function StickerSheet({ stickers }: { stickers: StickerView[] }) {
  const [size, setSize] = useState<"a6" | "a5">("a6");

  return (
    <div className={`sticker-sheet ${size === "a6" ? "sticker-a6" : "sticker-a5"}`}>
      {/* Chrome ignores the size of a named page and has no A6 keyword, so the sheet sets the default page in mm. */}
      <style>{size === "a6" ? PAGE_A6 : PAGE_A5}</style>
      <div className="print:hidden">
        <p className="text-sm font-semibold tracking-wide text-brand uppercase">Șofer</p>
        <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight text-brand-deep">Autocolante</h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          Un autocolant pentru fiecare sens. Alege A6 sau A5, apoi printează.
        </p>
        <div role="group" aria-label="Format" className="mt-4 grid grid-cols-2 gap-2">
          <SizeButton pressed={size === "a6"} onClick={() => setSize("a6")}>
            A6
          </SizeButton>
          <SizeButton pressed={size === "a5"} onClick={() => setSize("a5")}>
            A5
          </SizeButton>
        </div>
        <PrintButton />
      </div>
      <div className="mt-6 flex flex-col gap-6 print:mt-0 print:gap-0">
        {stickers.map((sticker) => (
          <article key={sticker.key} className="sticker-card">
            <p className="sticker-strip">
              {sticker.directionLabel} · {sticker.priceLabel}
            </p>
            <div className="flex items-center gap-2">
              <Image
                src="/brand/symbol-van.svg"
                width={44}
                height={27}
                alt=""
                aria-hidden
                unoptimized
                className="h-[27px] w-11 shrink-0"
              />
              <p className="font-display text-lg font-extrabold tracking-tight text-brand uppercase">{BRAND_NAME}</p>
            </div>
            <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-brand-deep">Scanează și rezervă</h2>
            <p className="mt-3 text-xl font-semibold leading-tight break-words text-ink">
              {sticker.fromName} → {sticker.toName}
            </p>
            <ul className="mt-3 flex flex-col gap-0.5 text-sm leading-5">
              {sticker.departures.map((departure, index) => (
                <li key={`${departure.time}-${departure.days}-${index}`}>
                  <span className="font-semibold tabular-nums">{departure.time}</span>
                  <span className="text-ink"> · {departure.days}</span>
                </li>
              ))}
            </ul>
            {sticker.plate ? <p className="mt-3 text-base font-semibold">{sticker.plate}</p> : null}
            <div
              className="sticker-qr mt-4"
              role="img"
              aria-label={`Cod QR pentru ${sticker.fromName} spre ${sticker.toName}`}
              dangerouslySetInnerHTML={{ __html: sticker.qrSvg }}
            />
          </article>
        ))}
      </div>
    </div>
  );
}

function SizeButton({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={
        pressed
          ? "inline-flex h-12 items-center justify-center rounded-xl bg-brand text-base font-semibold text-white"
          : "inline-flex h-12 items-center justify-center rounded-xl border border-line bg-card text-base font-semibold text-brand"
      }
    >
      {children}
    </button>
  );
}

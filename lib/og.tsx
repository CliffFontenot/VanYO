import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import {
  BRAND_NAME,
  COLOR_ACCENT,
  COLOR_BRAND,
  COLOR_BRAND_DEEP,
  COLOR_INK,
  COLOR_PAPER,
} from "@/lib/brand";

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png";

const DISPLAY = "Archivo";
const BODY = "Atkinson Hyperlegible";
const WHITE = "#FFFFFF";

const displayType = {
  fontFamily: DISPLAY,
  fontWeight: 800 as const,
};

const bodyType = {
  fontFamily: BODY,
  fontWeight: 400 as const,
};

function loadFont(file: string): Promise<ArrayBuffer> {
  return readFile(join(process.cwd(), "assets/fonts", file)).then((buffer) => {
    const copy = new ArrayBuffer(buffer.byteLength);
    new Uint8Array(copy).set(buffer);
    return copy;
  });
}

const cardFonts = Promise.all([
  loadFont("Archivo-ExtraBold.ttf"),
  loadFont("AtkinsonHyperlegible-Regular.ttf"),
  loadFont("AtkinsonHyperlegible-Bold.ttf"),
]);

let vanData: { white: string; pink: string } | null = null;

/** Read each van PNG once per process and embed it as a data URI. */
function vanSrc(tone: "white" | "pink"): string {
  if (!vanData) {
    const uri = (file: string) => {
      const buffer = readFileSync(join(process.cwd(), "assets/brand", file));
      return `data:image/png;base64,${buffer.toString("base64")}`;
    };
    vanData = { white: uri("van-white.png"), pink: uri("van-pink.png") };
  }
  return vanData[tone];
}

function Van({ tone }: { tone: "white" | "pink" }) {
  return (
    // Satori paints a plain img. next/image cannot render inside ImageResponse.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={vanSrc(tone)}
      width={118}
      height={72}
      alt=""
      style={{ width: 118, height: 72 }}
    />
  );
}

export async function cardResponse(element: ReactElement): Promise<ImageResponse> {
  const [archivo, atkinson, atkinsonBold] = await cardFonts;
  return new ImageResponse(element, {
    ...OG_SIZE,
    fonts: [
      { name: DISPLAY, data: archivo, weight: 800, style: "normal" },
      { name: BODY, data: atkinson, weight: 400, style: "normal" },
      { name: BODY, data: atkinsonBold, weight: 700, style: "normal" },
    ],
    // Chat apps fetch a card once per share. A short public cache keeps repeat renders off the server.
    headers: { "Cache-Control": "public, max-age=600, s-maxage=600, stale-while-revalidate=3600" },
  });
}

export function BrandShareCard({
  kicker,
  headline,
  lede = "România · primele rute: București, Ploiești, Sinaia",
}: {
  kicker?: string;
  headline: string;
  lede?: string;
}) {
  const showKicker = Boolean(kicker && kicker !== BRAND_NAME);
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        backgroundColor: COLOR_BRAND,
        color: WHITE,
        padding: "64px 72px",
        ...bodyType,
      }}
    >
      <div style={{ display: "flex", alignItems: "center" }}>
        <Van tone="white" />
        <div
          style={{
            display: "flex",
            marginLeft: 24,
            fontSize: 40,
            letterSpacing: 2,
            textTransform: "uppercase",
            color: WHITE,
            ...displayType,
          }}
        >
          {BRAND_NAME}
        </div>
      </div>
      {showKicker ? (
        <div
          style={{
            display: "flex",
            marginTop: 28,
            fontSize: 24,
            letterSpacing: 3,
            textTransform: "uppercase",
            color: WHITE,
          }}
        >
          {kicker}
        </div>
      ) : null}
      <div
        style={{
          display: "flex",
          marginTop: 24,
          fontSize: headlineSize(headline),
          lineHeight: 1.05,
          color: WHITE,
          ...displayType,
        }}
      >
        {headline}
      </div>
      <div
        style={{
          display: "flex",
          width: 128,
          height: 8,
          marginTop: 28,
          backgroundColor: COLOR_ACCENT,
          borderRadius: 4,
        }}
      />
      <div style={{ display: "flex", marginTop: 24, fontSize: 32, color: WHITE }}>{lede}</div>
    </div>
  );
}

export function TripShareCard({
  from,
  to,
  dateLabel,
  departsAt,
  arrivesAt,
  priceLabel,
  badge,
}: {
  from: string;
  to: string;
  dateLabel: string;
  departsAt: string;
  arrivesAt: string;
  priceLabel: string;
  badge: string;
}) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: COLOR_PAPER,
        color: COLOR_INK,
        ...bodyType,
      }}
    >
      <PaperHead aside={clip(badge, 36)} />
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, padding: "40px 64px 48px" }}>
        <RouteLine from={from} to={to} />
        <div style={{ display: "flex", marginTop: 24, fontSize: 32, color: COLOR_INK, textTransform: "capitalize" }}>
          {dateLabel}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 32 }}>
          <TimeBlock label="Plecare" value={departsAt} />
          <TimeBlock label="Sosire" value={arrivesAt} align="end" />
          <PriceChip label={priceLabel} />
        </div>
      </div>
    </div>
  );
}

export function SearchShareCard({
  from,
  to,
  dateLabel,
  countLabel,
  priceLabel,
}: {
  from: string;
  to: string;
  dateLabel: string;
  countLabel: string;
  priceLabel: string | null;
}) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: COLOR_PAPER,
        color: COLOR_INK,
        ...bodyType,
      }}
    >
      <PaperHead />
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, padding: "40px 64px 48px" }}>
        <RouteLine from={from} to={to} />
        <div style={{ display: "flex", marginTop: 24, fontSize: 32, textTransform: "capitalize" }}>{dateLabel}</div>
        <div style={{ display: "flex", marginTop: 36, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 44, color: COLOR_BRAND, ...displayType }}>{countLabel}</div>
          {priceLabel ? <PriceChip label={priceLabel} /> : <div style={{ display: "flex" }} />}
        </div>
      </div>
    </div>
  );
}

/** Same card as the search preview, with a free detail line instead of a capitalized date. */
export function RouteShareCard({
  from,
  to,
  detail,
  countLabel,
  priceLabel,
}: {
  from: string;
  to: string;
  detail: string;
  countLabel: string;
  priceLabel: string | null;
}) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: COLOR_PAPER,
        color: COLOR_INK,
        ...bodyType,
      }}
    >
      <PaperHead />
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, padding: "40px 64px 48px" }}>
        <RouteLine from={from} to={to} />
        <div style={{ display: "flex", marginTop: 24, fontSize: 32 }}>{detail}</div>
        <div style={{ display: "flex", marginTop: 36, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 44, color: COLOR_BRAND, ...displayType }}>{countLabel}</div>
          {priceLabel ? <PriceChip label={priceLabel} /> : <div style={{ display: "flex" }} />}
        </div>
      </div>
    </div>
  );
}

function PaperHead({ aside }: { aside?: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "36px 64px 0",
      }}
    >
      <div style={{ display: "flex", alignItems: "center" }}>
        <Van tone="pink" />
        <div
          style={{
            display: "flex",
            marginLeft: 20,
            fontSize: 40,
            letterSpacing: 1,
            textTransform: "uppercase",
            color: COLOR_BRAND_DEEP,
            ...displayType,
          }}
        >
          {BRAND_NAME}
        </div>
      </div>
      {aside ? (
        <div style={{ display: "flex", fontSize: 28, color: COLOR_BRAND }}>{aside}</div>
      ) : (
        <div style={{ display: "flex" }} />
      )}
    </div>
  );
}

function TimeBlock({ label, value, align = "start" }: { label: string; value: string; align?: "start" | "end" }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: align === "end" ? "flex-end" : "flex-start" }}>
      <div style={{ display: "flex", fontSize: 22, color: COLOR_BRAND }}>{label}</div>
      <div style={{ display: "flex", marginTop: 8, fontSize: 48, color: COLOR_BRAND_DEEP, ...displayType }}>{value}</div>
    </div>
  );
}

function PriceChip({ label }: { label: string }) {
  return (
    <div
      style={{
        display: "flex",
        backgroundColor: COLOR_ACCENT,
        color: COLOR_INK,
        fontSize: 40,
        lineHeight: 1.1,
        padding: "10px 22px",
        borderRadius: 999,
        ...displayType,
      }}
    >
      {label}
    </div>
  );
}

function RouteLine({ from, to }: { from: string; to: string }) {
  const size = routeFont(from, to);
  return (
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ display: "flex", fontSize: size, lineHeight: 1.1, color: COLOR_BRAND_DEEP, ...displayType }}>{from}</div>
      <div
        style={{
          display: "flex",
          width: 64,
          height: 8,
          margin: "0 24px",
          backgroundColor: COLOR_ACCENT,
          borderRadius: 4,
        }}
      />
      <div style={{ display: "flex", fontSize: size, lineHeight: 1.1, color: COLOR_BRAND_DEEP, ...displayType }}>{to}</div>
    </div>
  );
}

function headlineSize(text: string): number {
  if (text.length > 32) {
    return 52;
  }
  if (text.length > 22) {
    return 64;
  }
  return 76;
}

function routeFont(from: string, to: string): number {
  const length = from.length + to.length;
  if (length > 42) {
    return 40;
  }
  if (length > 32) {
    return 48;
  }
  if (length > 24) {
    return 54;
  }
  return 64;
}

function clip(value: string, max: number): string {
  const text = value.trim();
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max - 3)}...`;
}

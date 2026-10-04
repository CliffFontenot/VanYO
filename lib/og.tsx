import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { ReactElement } from "react";

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png";

const PAPER = "#f4efe4";
const INK = "#1c1712";
const PINE = "#1b4332";
const PINE_DEEP = "#10281e";
const GOLD = "#8a5e16";
const CARD = "#fffaf3";
const FONT = "Source Sans 3";

// The default OG font has no Latin Extended, so ș ț ă â î would render blank.
const cardFontData = readFile(join(process.cwd(), "assets/fonts/SourceSans3-Regular.ttf")).then(
  (buffer) => {
    const copy = new ArrayBuffer(buffer.byteLength);
    new Uint8Array(copy).set(buffer);
    return copy;
  },
);

export async function cardResponse(element: ReactElement): Promise<ImageResponse> {
  const data = await cardFontData;
  return new ImageResponse(element, {
    ...OG_SIZE,
    fonts: [{ name: FONT, data, weight: 400, style: "normal" }],
    // Chat apps fetch a card once per share. A short public cache keeps repeat renders off the server.
    headers: { "Cache-Control": "public, max-age=600, s-maxage=600, stale-while-revalidate=3600" },
  });
}

export function BrandShareCard({
  kicker = "Drum Bun",
  headline,
  lede = "România · primele rute: București, Ploiești, Sinaia",
}: {
  kicker?: string;
  headline: string;
  lede?: string;
}) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        backgroundColor: PINE_DEEP,
        color: PAPER,
        padding: "72px 80px",
        fontFamily: FONT,
      }}
    >
      <div style={{ display: "flex", fontSize: 28, letterSpacing: 4, color: PAPER, textTransform: "uppercase" }}>
        {kicker}
      </div>
      <div style={{ display: "flex", marginTop: 28, fontSize: 84, lineHeight: 1.05, color: PAPER }}>
        {headline}
      </div>
      <div style={{ display: "flex", width: 120, height: 8, marginTop: 36, backgroundColor: GOLD, borderRadius: 4 }} />
      <div style={{ display: "flex", marginTop: 28, fontSize: 36, color: PAPER }}>{lede}</div>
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
        backgroundColor: PAPER,
        color: INK,
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: PINE,
          color: PAPER,
          padding: "36px 64px",
        }}
      >
        <div style={{ display: "flex", fontSize: 42 }}>Drum Bun</div>
        <div style={{ display: "flex", fontSize: 28, color: PAPER }}>{clip(badge, 36)}</div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flexGrow: 1,
          padding: "48px 64px 56px",
        }}
      >
        <RouteLine from={from} to={to} />
        <div style={{ display: "flex", marginTop: 28, fontSize: 32, color: INK, textTransform: "capitalize" }}>
          {dateLabel}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            marginTop: 36,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 24, color: PINE }}>Plecare</div>
            <div style={{ display: "flex", marginTop: 8, fontSize: 48, color: PINE_DEEP }}>{departsAt}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ display: "flex", fontSize: 24, color: PINE }}>Sosire</div>
            <div style={{ display: "flex", marginTop: 8, fontSize: 48, color: PINE_DEEP }}>{arrivesAt}</div>
          </div>
          <div style={{ display: "flex", fontSize: 48, color: PINE_DEEP }}>{priceLabel}</div>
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
        backgroundColor: CARD,
        color: INK,
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          backgroundColor: PINE_DEEP,
          color: PAPER,
          padding: "36px 64px",
          fontSize: 42,
        }}
      >
        Drum Bun
      </div>
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, padding: "48px 64px 56px" }}>
        <RouteLine from={from} to={to} />
        <div style={{ display: "flex", marginTop: 28, fontSize: 32, textTransform: "capitalize" }}>{dateLabel}</div>
        <div style={{ display: "flex", marginTop: 40, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 48, color: PINE }}>{countLabel}</div>
          {priceLabel ? (
            <div style={{ display: "flex", fontSize: 48, color: PINE_DEEP }}>{priceLabel}</div>
          ) : (
            <div style={{ display: "flex" }} />
          )}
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
        backgroundColor: CARD,
        color: INK,
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          backgroundColor: PINE_DEEP,
          color: PAPER,
          padding: "36px 64px",
          fontSize: 42,
        }}
      >
        Drum Bun
      </div>
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, padding: "48px 64px 56px" }}>
        <RouteLine from={from} to={to} />
        <div style={{ display: "flex", marginTop: 28, fontSize: 32 }}>{detail}</div>
        <div style={{ display: "flex", marginTop: 40, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 48, color: PINE }}>{countLabel}</div>
          {priceLabel ? (
            <div style={{ display: "flex", fontSize: 48, color: PINE_DEEP }}>{priceLabel}</div>
          ) : (
            <div style={{ display: "flex" }} />
          )}
        </div>
      </div>
    </div>
  );
}

function RouteLine({ from, to }: { from: string; to: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ display: "flex", fontSize: routeFont(from, to), lineHeight: 1.1, color: PINE_DEEP }}>{from}</div>
      <div
        style={{
          display: "flex",
          width: 64,
          height: 8,
          margin: "0 24px",
          backgroundColor: "#8a5e16",
          borderRadius: 4,
        }}
      />
      <div style={{ display: "flex", fontSize: routeFont(from, to), lineHeight: 1.1, color: PINE_DEEP }}>{to}</div>
    </div>
  );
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

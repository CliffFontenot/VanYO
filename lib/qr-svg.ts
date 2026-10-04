import { toString } from "qrcode";

/** Server-side SVG. The quiet zone stays white so a phone can scan a print. */
export async function qrSvg(value: string): Promise<string> {
  const svg = await toString(value, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#1c1712ff", light: "#ffffffff" },
  });
  return svg.replace(/<\?xml[^>]*>\s*/i, "").replace(/<!DOCTYPE[^>]*>\s*/i, "");
}

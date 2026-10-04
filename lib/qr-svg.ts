import { toString } from "qrcode";
import { COLOR_INK } from "@/lib/brand";

/** Server-side SVG. Dark modules stay ink on a white quiet zone so a phone can scan a print. */
export async function qrSvg(value: string): Promise<string> {
  const svg = await toString(value, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: `${COLOR_INK}ff`, light: "#ffffffff" },
  });
  return svg.replace(/<\?xml[^>]*>\s*/i, "").replace(/<!DOCTYPE[^>]*>\s*/i, "");
}

import { BrandShareCard, OG_CONTENT_TYPE, OG_SIZE, cardResponse } from "@/lib/og";

export const alt = "Rute Drum Bun";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return cardResponse(<BrandShareCard headline="Rute" lede="Orare și prețuri" />);
}

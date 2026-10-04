import { BrandShareCard, OG_CONTENT_TYPE, OG_SIZE, cardResponse } from "@/lib/og";

export const alt = "Drum Bun. Curse între București, Ploiești și Sinaia.";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return cardResponse(
    <BrandShareCard headline="O călătorie bună" lede="București · Ploiești · Sinaia" />,
  );
}

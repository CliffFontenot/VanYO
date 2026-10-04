import { BrandShareCard, OG_CONTENT_TYPE, OG_SIZE, cardResponse } from "@/lib/og";

export const alt =
  "Drum Bun. Microbuze în România. Primele rute sunt pe coridorul București – Ploiești – Sinaia.";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return cardResponse(
    <BrandShareCard headline="O călătorie bună" lede="România · primele rute: București, Ploiești, Sinaia" />,
  );
}

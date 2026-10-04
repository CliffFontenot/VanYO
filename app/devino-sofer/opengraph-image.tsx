import { BRAND_NAME } from "@/lib/brand";
import { BrandShareCard, OG_CONTENT_TYPE, OG_SIZE, cardResponse } from "@/lib/og";

export const alt = `Devino șofer pe ${BRAND_NAME}.`;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return cardResponse(
    <BrandShareCard kicker="Șofer" headline="Devino șofer" lede="România · primele rute: București, Ploiești, Sinaia" />,
  );
}

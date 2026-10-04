import { BRAND_NAME } from "@/lib/brand";
import { BrandShareCard, cardResponse } from "@/lib/og";

/** Generic card. This route has no token and must not read one. */
export function GET() {
  return cardResponse(
    <BrandShareCard headline={`Urmărește cursa pe ${BRAND_NAME}`} lede="România · primele rute: București, Ploiești, Sinaia" />,
  );
}

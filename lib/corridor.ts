import { cityName, isCityId, type CityId } from "@/lib/places";

/** The first routes Drum Bun listed. The service itself covers Romania. */
export const CITIES = [
  { id: "bucharest", name: "București" },
  { id: "ploiesti", name: "Ploiești" },
  { id: "sinaia", name: "Sinaia" },
] as const;

export type { CityId };
export { cityName, isCityId };

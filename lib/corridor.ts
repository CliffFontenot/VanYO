export const CITIES = [
  { id: "bucharest", name: "București" },
  { id: "ploiesti", name: "Ploiești" },
  { id: "sinaia", name: "Sinaia" },
] as const;

export type CityId = (typeof CITIES)[number]["id"];

export function isCityId(value: string): value is CityId {
  return CITIES.some((city) => city.id === value);
}

export function cityName(id: CityId): string {
  const city = CITIES.find((item) => item.id === id);
  if (!city) {
    throw new Error(`Unknown city: ${id}`);
  }
  return city.name;
}

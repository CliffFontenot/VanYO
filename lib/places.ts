import { CITIES, type CityId } from "@/lib/corridor";

/**
 * Places a route page can name. The 41 county seats, București, Ciorani, and Sinaia.
 * Slugs are the Romanian name without diacritics. Coordinates are approximate city centers.
 * cityId is set only for the corridor Drum Bun serves today.
 */
export type Place = {
  id: string;
  name: string;
  slug: string;
  county: string;
  latitude: number;
  longitude: number;
  cityId: CityId | null;
};

export type RoutePair = {
  from: Place;
  to: Place;
  slug: string;
};

/** 2021 census order: București, Cluj-Napoca, Iași, Constanța, Timișoara, Brașov, Craiova, Galați, Oradea, Ploiești. */
export const LARGEST_PLACE_IDS = [
  "bucharest",
  "cluj-napoca",
  "iasi",
  "constanta",
  "timisoara",
  "brasov",
  "craiova",
  "galati",
  "oradea",
  "ploiesti",
] as const;

const SERVED_ROUTE_SLUGS = [
  "bucuresti-ploiesti",
  "ploiesti-bucuresti",
  "bucuresti-sinaia",
  "sinaia-bucuresti",
  "ploiesti-sinaia",
  "sinaia-ploiesti",
] as const;

export const PLACES: readonly Place[] = [
  { id: "alba-iulia", name: "Alba Iulia", slug: "alba-iulia", county: "Alba", latitude: 46.0733, longitude: 23.5805, cityId: null },
  { id: "alexandria", name: "Alexandria", slug: "alexandria", county: "Teleorman", latitude: 43.9758, longitude: 25.329, cityId: null },
  { id: "arad", name: "Arad", slug: "arad", county: "Arad", latitude: 46.1866, longitude: 21.3123, cityId: null },
  { id: "bacau", name: "Bacău", slug: "bacau", county: "Bacău", latitude: 46.5671, longitude: 26.9146, cityId: null },
  { id: "baia-mare", name: "Baia Mare", slug: "baia-mare", county: "Maramureș", latitude: 47.6567, longitude: 23.5683, cityId: null },
  { id: "bistrita", name: "Bistrița", slug: "bistrita", county: "Bistrița-Năsăud", latitude: 47.1393, longitude: 24.4891, cityId: null },
  { id: "botosani", name: "Botoșani", slug: "botosani", county: "Botoșani", latitude: 47.7484, longitude: 26.6694, cityId: null },
  { id: "brasov", name: "Brașov", slug: "brasov", county: "Brașov", latitude: 45.6579, longitude: 25.6012, cityId: null },
  { id: "braila", name: "Brăila", slug: "braila", county: "Brăila", latitude: 45.2692, longitude: 27.9575, cityId: null },
  { id: "bucharest", name: "București", slug: "bucuresti", county: "București", latitude: 44.4268, longitude: 26.1025, cityId: "bucharest" },
  { id: "buftea", name: "Buftea", slug: "buftea", county: "Ilfov", latitude: 44.5625, longitude: 25.9494, cityId: null },
  { id: "buzau", name: "Buzău", slug: "buzau", county: "Buzău", latitude: 45.15, longitude: 26.8333, cityId: null },
  { id: "calarasi", name: "Călărași", slug: "calarasi", county: "Călărași", latitude: 44.2028, longitude: 27.33, cityId: null },
  { id: "ciorani", name: "Ciorani", slug: "ciorani", county: "Prahova", latitude: 44.8333, longitude: 26.4, cityId: null },
  { id: "cluj-napoca", name: "Cluj-Napoca", slug: "cluj-napoca", county: "Cluj", latitude: 46.7712, longitude: 23.6236, cityId: null },
  { id: "constanta", name: "Constanța", slug: "constanta", county: "Constanța", latitude: 44.1598, longitude: 28.6348, cityId: null },
  { id: "craiova", name: "Craiova", slug: "craiova", county: "Dolj", latitude: 44.319, longitude: 23.7965, cityId: null },
  { id: "deva", name: "Deva", slug: "deva", county: "Hunedoara", latitude: 45.8781, longitude: 22.912, cityId: null },
  { id: "drobeta-turnu-severin", name: "Drobeta-Turnu Severin", slug: "drobeta-turnu-severin", county: "Mehedinți", latitude: 44.6369, longitude: 22.6597, cityId: null },
  { id: "focsani", name: "Focșani", slug: "focsani", county: "Vrancea", latitude: 45.6967, longitude: 27.1844, cityId: null },
  { id: "galati", name: "Galați", slug: "galati", county: "Galați", latitude: 45.4353, longitude: 28.008, cityId: null },
  { id: "giurgiu", name: "Giurgiu", slug: "giurgiu", county: "Giurgiu", latitude: 43.9037, longitude: 25.9699, cityId: null },
  { id: "iasi", name: "Iași", slug: "iasi", county: "Iași", latitude: 47.1585, longitude: 27.6014, cityId: null },
  { id: "miercurea-ciuc", name: "Miercurea Ciuc", slug: "miercurea-ciuc", county: "Harghita", latitude: 46.361, longitude: 25.803, cityId: null },
  { id: "oradea", name: "Oradea", slug: "oradea", county: "Bihor", latitude: 47.0465, longitude: 21.9189, cityId: null },
  { id: "piatra-neamt", name: "Piatra Neamț", slug: "piatra-neamt", county: "Neamț", latitude: 46.9276, longitude: 26.3705, cityId: null },
  { id: "pitesti", name: "Pitești", slug: "pitesti", county: "Argeș", latitude: 44.8565, longitude: 24.8692, cityId: null },
  { id: "ploiesti", name: "Ploiești", slug: "ploiesti", county: "Prahova", latitude: 44.9413, longitude: 26.0225, cityId: "ploiesti" },
  { id: "ramnicu-valcea", name: "Râmnicu Vâlcea", slug: "ramnicu-valcea", county: "Vâlcea", latitude: 45.1042, longitude: 24.375, cityId: null },
  { id: "resita", name: "Reșița", slug: "resita", county: "Caraș-Severin", latitude: 45.3009, longitude: 21.889, cityId: null },
  { id: "satu-mare", name: "Satu Mare", slug: "satu-mare", county: "Satu Mare", latitude: 47.792, longitude: 22.8749, cityId: null },
  { id: "sfantu-gheorghe", name: "Sfântu Gheorghe", slug: "sfantu-gheorghe", county: "Covasna", latitude: 45.8661, longitude: 25.7936, cityId: null },
  { id: "sibiu", name: "Sibiu", slug: "sibiu", county: "Sibiu", latitude: 45.7983, longitude: 24.1256, cityId: null },
  { id: "sinaia", name: "Sinaia", slug: "sinaia", county: "Prahova", latitude: 45.3493, longitude: 25.5514, cityId: "sinaia" },
  { id: "slatina", name: "Slatina", slug: "slatina", county: "Olt", latitude: 44.4297, longitude: 24.3636, cityId: null },
  { id: "slobozia", name: "Slobozia", slug: "slobozia", county: "Ialomița", latitude: 44.5639, longitude: 27.3663, cityId: null },
  { id: "suceava", name: "Suceava", slug: "suceava", county: "Suceava", latitude: 47.6514, longitude: 26.2556, cityId: null },
  { id: "targoviste", name: "Târgoviște", slug: "targoviste", county: "Dâmbovița", latitude: 44.9244, longitude: 25.4572, cityId: null },
  { id: "targu-jiu", name: "Târgu Jiu", slug: "targu-jiu", county: "Gorj", latitude: 45.0349, longitude: 23.2747, cityId: null },
  { id: "targu-mures", name: "Târgu Mureș", slug: "targu-mures", county: "Mureș", latitude: 46.5425, longitude: 24.5574, cityId: null },
  { id: "timisoara", name: "Timișoara", slug: "timisoara", county: "Timiș", latitude: 45.7489, longitude: 21.2087, cityId: null },
  { id: "tulcea", name: "Tulcea", slug: "tulcea", county: "Tulcea", latitude: 45.1786, longitude: 28.8056, cityId: null },
  { id: "vaslui", name: "Vaslui", slug: "vaslui", county: "Vaslui", latitude: 46.6403, longitude: 27.7271, cityId: null },
  { id: "zalau", name: "Zalău", slug: "zalau", county: "Sălaj", latitude: 47.1914, longitude: 23.0572, cityId: null },
];

const PLACE_BY_ID = new Map(PLACES.map((place) => [place.id, place]));
const PLACE_BY_SLUG = new Map(PLACES.map((place) => [place.slug, place]));

const EXTRA_PLACE_IDS = new Set(["bucharest", "ciorani", "sinaia"]);

export function placeById(id: string): Place | undefined {
  return PLACE_BY_ID.get(id);
}

export function romanianSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/ă|â/g, "a")
    .replace(/î/g, "i")
    .replace(/ș|ş/g, "s")
    .replace(/ț|ţ/g, "t")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function pairByIds(fromId: string, toId: string): RoutePair | null {
  const from = PLACE_BY_ID.get(fromId);
  const to = PLACE_BY_ID.get(toId);
  if (!from || !to || from.id === to.id) {
    return null;
  }
  return makePair(from, to);
}

/** Unknown, same-place, and ambiguous slugs are null. The page answers 404. */
export function parseRouteSlug(pereche: string): RoutePair | null {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(pereche)) {
    return null;
  }
  const matches: RoutePair[] = [];
  for (const from of PLACES) {
    const prefix = `${from.slug}-`;
    if (!pereche.startsWith(prefix)) {
      continue;
    }
    const to = PLACE_BY_SLUG.get(pereche.slice(prefix.length));
    if (to && to.id !== from.id) {
      matches.push(makePair(from, to));
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

export function reversePair(pair: RoutePair): RoutePair {
  return makePair(pair.to, pair.from);
}

export function pairIsServed(pair: RoutePair): boolean {
  return pair.from.cityId !== null && pair.to.cityId !== null;
}

export function servedPairs(): RoutePair[] {
  return SERVED_ROUTE_SLUGS.map((slug) => {
    const pair = parseRouteSlug(slug);
    if (!pair || !pairIsServed(pair)) {
      throw new Error(`Served route ${slug} is missing from the place list.`);
    }
    return pair;
  });
}

/** Directed pairs among the 10 largest cities, served corridor pairs left out. */
export function popularUnservedPairs(): RoutePair[] {
  const largest = LARGEST_PLACE_IDS.map((id) => {
    const place = PLACE_BY_ID.get(id);
    if (!place) {
      throw new Error(`Largest place ${id} is missing.`);
    }
    return place;
  });
  const served = new Set(servedPairs().map((pair) => pair.slug));
  const pairs: RoutePair[] = [];
  for (const from of largest) {
    for (const to of largest) {
      if (from.id === to.id) {
        continue;
      }
      const pair = makePair(from, to);
      if (!served.has(pair.slug)) {
        pairs.push(pair);
      }
    }
  }
  return pairs;
}

/** Home, search, driver signup, the route index, served pairs, and pairs among the 10 largest cities. */
export function sitemapPaths(): string[] {
  const paths = new Set<string>(["/", "/trips", "/devino-sofer", "/rute"]);
  for (const pair of servedPairs()) {
    paths.add(`/rute/${pair.slug}`);
  }
  for (const id of LARGEST_PLACE_IDS) {
    for (const other of LARGEST_PLACE_IDS) {
      if (id === other) {
        continue;
      }
      const pair = pairByIds(id, other);
      if (pair) {
        paths.add(`/rute/${pair.slug}`);
      }
    }
  }
  return [...paths];
}

function makePair(from: Place, to: Place): RoutePair {
  return { from, to, slug: `${from.slug}-${to.slug}` };
}

function assertPlaces(): void {
  if (PLACES.length !== 44) {
    throw new Error(`Expected 44 places, found ${PLACES.length}.`);
  }
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const seatCounties = new Set<string>();
  for (const place of PLACES) {
    if (ids.has(place.id) || slugs.has(place.slug)) {
      throw new Error(`Duplicate place ${place.id}.`);
    }
    ids.add(place.id);
    slugs.add(place.slug);
    if (place.slug !== romanianSlug(place.name)) {
      throw new Error(`Slug for ${place.name} should be ${romanianSlug(place.name)}.`);
    }
    if (place.latitude < 43 || place.latitude > 49 || place.longitude < 20 || place.longitude > 30) {
      throw new Error(`Coordinates for ${place.name} are outside Romania.`);
    }
    if (!EXTRA_PLACE_IDS.has(place.id)) {
      if (seatCounties.has(place.county)) {
        throw new Error(`County ${place.county} has two seats.`);
      }
      seatCounties.add(place.county);
    }
  }
  if (seatCounties.size !== 41) {
    throw new Error(`Expected 41 county seats, found ${seatCounties.size}.`);
  }
  if (PLACES.filter((place) => place.county === "Prahova").length !== 3) {
    throw new Error("Prahova should list Ploiești, Ciorani, and Sinaia.");
  }
  for (const city of CITIES) {
    const place = PLACES.find((item) => item.cityId === city.id);
    if (!place || place.name !== city.name) {
      throw new Error(`Corridor city ${city.id} does not match the place list.`);
    }
  }
  const slugList = [...slugs];
  for (let i = 0; i < slugList.length; i += 1) {
    for (let j = 0; j < slugList.length; j += 1) {
      if (i !== j && slugList[j].startsWith(`${slugList[i]}-`)) {
        throw new Error(`Place slug ${slugList[i]} is a prefix of ${slugList[j]}.`);
      }
    }
  }
  if (servedPairs().length !== 6) {
    throw new Error("Expected 6 served corridor pairs.");
  }
  if (popularUnservedPairs().length !== 88) {
    throw new Error("Expected 88 popular unserved pairs.");
  }
  if (sitemapPaths().filter((path) => path.startsWith("/rute/")).length !== 94) {
    throw new Error("Expected 94 route URLs in the sitemap.");
  }
}

assertPlaces();

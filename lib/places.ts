/**
 * Every place a rider or driver can name. The 41 county seats, București, Ciorani, and Sinaia.
 * The place id is the city id. Slugs are the Romanian name without diacritics.
 * Coordinates are approximate centers.
 */
import { isInRomania } from "@/lib/romania";

export type Place = {
  id: string;
  name: string;
  slug: string;
  county: string;
  latitude: number;
  longitude: number;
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

export const PLACES: readonly Place[] = [
  { id: "alba-iulia", name: "Alba Iulia", slug: "alba-iulia", county: "Alba", latitude: 46.0733, longitude: 23.5805 },
  { id: "alexandria", name: "Alexandria", slug: "alexandria", county: "Teleorman", latitude: 43.9758, longitude: 25.329 },
  { id: "arad", name: "Arad", slug: "arad", county: "Arad", latitude: 46.1866, longitude: 21.3123 },
  { id: "bacau", name: "Bacău", slug: "bacau", county: "Bacău", latitude: 46.5671, longitude: 26.9146 },
  { id: "baia-mare", name: "Baia Mare", slug: "baia-mare", county: "Maramureș", latitude: 47.6567, longitude: 23.5683 },
  { id: "bistrita", name: "Bistrița", slug: "bistrita", county: "Bistrița-Năsăud", latitude: 47.1393, longitude: 24.4891 },
  { id: "botosani", name: "Botoșani", slug: "botosani", county: "Botoșani", latitude: 47.7484, longitude: 26.6694 },
  { id: "brasov", name: "Brașov", slug: "brasov", county: "Brașov", latitude: 45.6579, longitude: 25.6012 },
  { id: "braila", name: "Brăila", slug: "braila", county: "Brăila", latitude: 45.2692, longitude: 27.9575 },
  { id: "bucharest", name: "București", slug: "bucuresti", county: "București", latitude: 44.4268, longitude: 26.1025 },
  { id: "buftea", name: "Buftea", slug: "buftea", county: "Ilfov", latitude: 44.5625, longitude: 25.9494 },
  { id: "buzau", name: "Buzău", slug: "buzau", county: "Buzău", latitude: 45.15, longitude: 26.8333 },
  { id: "calarasi", name: "Călărași", slug: "calarasi", county: "Călărași", latitude: 44.2028, longitude: 27.33 },
  { id: "ciorani", name: "Ciorani", slug: "ciorani", county: "Prahova", latitude: 44.8333, longitude: 26.4 },
  { id: "cluj-napoca", name: "Cluj-Napoca", slug: "cluj-napoca", county: "Cluj", latitude: 46.7712, longitude: 23.6236 },
  { id: "constanta", name: "Constanța", slug: "constanta", county: "Constanța", latitude: 44.1598, longitude: 28.6348 },
  { id: "craiova", name: "Craiova", slug: "craiova", county: "Dolj", latitude: 44.319, longitude: 23.7965 },
  { id: "deva", name: "Deva", slug: "deva", county: "Hunedoara", latitude: 45.8781, longitude: 22.912 },
  { id: "drobeta-turnu-severin", name: "Drobeta-Turnu Severin", slug: "drobeta-turnu-severin", county: "Mehedinți", latitude: 44.6369, longitude: 22.6597 },
  { id: "focsani", name: "Focșani", slug: "focsani", county: "Vrancea", latitude: 45.6967, longitude: 27.1844 },
  { id: "galati", name: "Galați", slug: "galati", county: "Galați", latitude: 45.4353, longitude: 28.008 },
  { id: "giurgiu", name: "Giurgiu", slug: "giurgiu", county: "Giurgiu", latitude: 43.9037, longitude: 25.9699 },
  { id: "iasi", name: "Iași", slug: "iasi", county: "Iași", latitude: 47.1585, longitude: 27.6014 },
  { id: "miercurea-ciuc", name: "Miercurea Ciuc", slug: "miercurea-ciuc", county: "Harghita", latitude: 46.361, longitude: 25.803 },
  { id: "oradea", name: "Oradea", slug: "oradea", county: "Bihor", latitude: 47.0465, longitude: 21.9189 },
  { id: "piatra-neamt", name: "Piatra Neamț", slug: "piatra-neamt", county: "Neamț", latitude: 46.9276, longitude: 26.3705 },
  { id: "pitesti", name: "Pitești", slug: "pitesti", county: "Argeș", latitude: 44.8565, longitude: 24.8692 },
  { id: "ploiesti", name: "Ploiești", slug: "ploiesti", county: "Prahova", latitude: 44.9413, longitude: 26.0225 },
  { id: "ramnicu-valcea", name: "Râmnicu Vâlcea", slug: "ramnicu-valcea", county: "Vâlcea", latitude: 45.1042, longitude: 24.375 },
  { id: "resita", name: "Reșița", slug: "resita", county: "Caraș-Severin", latitude: 45.3009, longitude: 21.889 },
  { id: "satu-mare", name: "Satu Mare", slug: "satu-mare", county: "Satu Mare", latitude: 47.792, longitude: 22.8749 },
  { id: "sfantu-gheorghe", name: "Sfântu Gheorghe", slug: "sfantu-gheorghe", county: "Covasna", latitude: 45.8661, longitude: 25.7936 },
  { id: "sibiu", name: "Sibiu", slug: "sibiu", county: "Sibiu", latitude: 45.7983, longitude: 24.1256 },
  { id: "sinaia", name: "Sinaia", slug: "sinaia", county: "Prahova", latitude: 45.3493, longitude: 25.5514 },
  { id: "slatina", name: "Slatina", slug: "slatina", county: "Olt", latitude: 44.4297, longitude: 24.3636 },
  { id: "slobozia", name: "Slobozia", slug: "slobozia", county: "Ialomița", latitude: 44.5639, longitude: 27.3663 },
  { id: "suceava", name: "Suceava", slug: "suceava", county: "Suceava", latitude: 47.6514, longitude: 26.2556 },
  { id: "targoviste", name: "Târgoviște", slug: "targoviste", county: "Dâmbovița", latitude: 44.9244, longitude: 25.4572 },
  { id: "targu-jiu", name: "Târgu Jiu", slug: "targu-jiu", county: "Gorj", latitude: 45.0349, longitude: 23.2747 },
  { id: "targu-mures", name: "Târgu Mureș", slug: "targu-mures", county: "Mureș", latitude: 46.5425, longitude: 24.5574 },
  { id: "timisoara", name: "Timișoara", slug: "timisoara", county: "Timiș", latitude: 45.7489, longitude: 21.2087 },
  { id: "tulcea", name: "Tulcea", slug: "tulcea", county: "Tulcea", latitude: 45.1786, longitude: 28.8056 },
  { id: "vaslui", name: "Vaslui", slug: "vaslui", county: "Vaslui", latitude: 46.6403, longitude: 27.7271 },
  { id: "zalau", name: "Zalău", slug: "zalau", county: "Sălaj", latitude: 47.1914, longitude: 23.0572 },
];

/** A place id from the list above. Validated with isCityId. */
export type CityId = string;

const PLACE_BY_ID = new Map(PLACES.map((place) => [place.id, place]));
const PLACE_BY_SLUG = new Map(PLACES.map((place) => [place.slug, place]));

const EXTRA_PLACE_IDS = new Set(["bucharest", "ciorani", "sinaia"]);

const FIRST_ROUTE_PLACES = [
  { id: "bucharest", name: "București" },
  { id: "ploiesti", name: "Ploiești" },
  { id: "sinaia", name: "Sinaia" },
] as const;

export function placeById(id: string): Place | undefined {
  return PLACE_BY_ID.get(id);
}

export function isCityId(value: string): boolean {
  return PLACE_BY_ID.has(value);
}

export function cityName(id: CityId): string {
  const place = PLACE_BY_ID.get(id);
  if (!place) {
    throw new Error(`Unknown city: ${id}`);
  }
  return place.name;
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

/** Directed pairs among the 10 largest cities, minus any slug already served. */
export function popularPairs(servedSlugs: ReadonlySet<string>): RoutePair[] {
  const largest = LARGEST_PLACE_IDS.map((id) => {
    const place = PLACE_BY_ID.get(id);
    if (!place) {
      throw new Error(`Largest place ${id} is missing.`);
    }
    return place;
  });
  const pairs: RoutePair[] = [];
  for (const from of largest) {
    for (const to of largest) {
      if (from.id === to.id) {
        continue;
      }
      const pair = makePair(from, to);
      if (!servedSlugs.has(pair.slug)) {
        pairs.push(pair);
      }
    }
  }
  return pairs;
}

/** Home, search, driver signup, the route index, and pairs among the 10 largest cities. */
export function staticSitemapPaths(): string[] {
  const paths = new Set<string>(["/", "/trips", "/devino-sofer", "/rute"]);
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
    if (!isInRomania(place.latitude, place.longitude)) {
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
  for (const city of FIRST_ROUTE_PLACES) {
    const place = PLACE_BY_ID.get(city.id);
    if (!place || place.name !== city.name) {
      throw new Error(`Place ${city.id} does not match ${city.name}.`);
    }
  }
  const slugList = [...slugs];
  for (let index = 0; index < slugList.length; index += 1) {
    for (let other = 0; other < slugList.length; other += 1) {
      if (index !== other && slugList[other].startsWith(`${slugList[index]}-`)) {
        throw new Error(`Place slug ${slugList[index]} is a prefix of ${slugList[other]}.`);
      }
    }
  }
  if (staticSitemapPaths().filter((path) => path.startsWith("/rute/")).length !== 90) {
    throw new Error("Expected 90 largest-city route URLs in the static sitemap.");
  }
}

assertPlaces();

import { anchorStopId, isCatalogCity } from "@/lib/catalog-shared";
import type { Sql, Tx } from "@/lib/db";
import { isCityId, placeById } from "@/lib/places";
import { normalizeStopName } from "@/lib/stop-name";

/** One anchor stop per place outside the original three. Inserted only when a trip needs it. */
export async function ensureCityStop(sql: Sql | Tx, cityId: string): Promise<void> {
  if (!isCityId(cityId) || isCatalogCity(cityId)) {
    return;
  }
  const place = placeById(cityId);
  if (!place) {
    return;
  }
  const id = anchorStopId(cityId);
  const nameKey = normalizeStopName(place.name);
  await sql`
    INSERT INTO stops (id, city_id, name, label, latitude, longitude, name_key)
    VALUES (
      ${id}, ${place.id}, ${place.name}, ${"PLACE"}, ${place.latitude}, ${place.longitude}, ${nameKey}
    )
    ON CONFLICT (id) DO NOTHING
  `;
}

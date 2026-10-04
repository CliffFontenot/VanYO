import { clientIp } from "@/lib/drive-access";
import { allowIp } from "@/lib/ip-limit";
import { suggestLocalities } from "@/lib/localities";

const WINDOW_MS = 60 * 1000;
const MAX_PER_IP = 60;

/** Locality names for the rider search field. At most 10. No coordinates. */
export async function GET(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams.get("q") ?? "";
  if (!allowIp("localitati", await clientIp(), MAX_PER_IP, WINDOW_MS)) {
    return Response.json({ results: [] }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }
  const results = suggestLocalities(query, 10).map((locality) => ({
    id: locality.id,
    label: locality.label,
  }));
  return Response.json(
    { results },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}

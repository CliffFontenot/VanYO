import { readDriveAccess } from "@/lib/drive-access";
import { dailyStatsCsv } from "@/lib/validation-stats";

export async function GET(request: Request): Promise<Response> {
  const access = await readDriveAccess();
  if (access === "locked") {
    return new Response("Introdu PIN-ul.", { status: 401 });
  }
  const route = new URL(request.url).searchParams.get("ruta") ?? "all";
  const csv = await dailyStatsCsv(route);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="vanyo-zilnic.csv"',
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

import { connection } from "next/server";
import { readPublicRide } from "@/lib/ride-share";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};

type RouteContext = {
  params: Promise<{ token: string }>;
};

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  await connection();
  const { token } = await context.params;
  const result = await readPublicRide(token);
  if (!result.ok) {
    return Response.json({ message: result.message }, { status: result.status, headers: PRIVATE_HEADERS });
  }
  return Response.json(result.view, { status: 200, headers: PRIVATE_HEADERS });
}

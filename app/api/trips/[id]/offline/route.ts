import { postTripOffline } from "@/lib/drive-run";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  return postTripOffline(id);
}

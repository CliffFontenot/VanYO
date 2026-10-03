import { postTripOnline } from "@/lib/drive-run";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  return postTripOnline(id, request);
}

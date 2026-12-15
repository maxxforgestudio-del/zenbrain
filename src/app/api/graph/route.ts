import { getGraph } from "@/lib/vault";
export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json(await getGraph());
}

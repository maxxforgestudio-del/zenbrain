import { getNote } from "@/lib/vault";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const note = await getNote(id);
  return note ? Response.json(note) : Response.json({ error: "not found" }, { status: 404 });
}

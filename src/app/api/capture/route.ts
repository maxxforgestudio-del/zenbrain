import { z } from "zod";
import { captureNote } from "@/lib/vault";
import { retain } from "@/lib/hindsight";
import { authorized, isOwner, unauthorized } from "@/lib/auth";

const Body = z.object({
  text: z.string().min(1).max(20_000),
  domain: z.string(),
  title: z.string().max(120).optional(),
  tags: z.array(z.string().max(40)).max(12).optional(),
});

export async function POST(req: Request) {
  // AIs use a token; the dashboard's ⌘K capture is covered by the site login.
  if (!(await authorized(req)) && !(await isOwner(req))) return unauthorized(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });
  try {
    const note = await captureNote(parsed.data);
    const hindsight = await retain(parsed.data.text, { note: note.id, domain: note.domain, title: note.title });
    return Response.json({ note, hindsight }, { status: 201 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}

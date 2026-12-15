import { z } from "zod";
import { isOwner } from "@/lib/auth";
import { createKey, listConnections, revoke } from "@/lib/oauth";

export const dynamic = "force-dynamic";

const deny = () => Response.json({ error: "owner only" }, { status: 401, headers: { "WWW-Authenticate": 'Basic realm="restricted"' } });

/** Owner-only: list connected AIs. */
export async function GET(req: Request) {
  if (!(await isOwner(req))) return deny();
  return Response.json(await listConnections(), { headers: { "Cache-Control": "no-store" } });
}

/** Owner-only: make a named key for an AI that can't use OAuth. The key is shown once. */
export async function POST(req: Request) {
  if (!(await isOwner(req))) return deny();
  const p = z.object({ name: z.string().min(1).max(60) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "name required" }, { status: 400 });
  return Response.json(await createKey(p.data.name), { status: 201, headers: { "Cache-Control": "no-store" } });
}

/** Owner-only: disconnect an AI (OAuth connection or key). */
export async function DELETE(req: Request) {
  if (!(await isOwner(req))) return deny();
  const id = new URL(req.url).searchParams.get("id") ?? "";
  return (await revoke(id)) ? Response.json({ ok: true }) : Response.json({ error: "not found" }, { status: 404 });
}

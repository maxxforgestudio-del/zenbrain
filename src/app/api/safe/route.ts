import { z } from "zod";
import { isOwner } from "@/lib/auth";
import { ownerDelete, ownerNewCode, ownerReveal, ownerSave, ownerView } from "@/lib/secrets";

export const dynamic = "force-dynamic";

/**
 * The owner's Secrets page: current one-time access code, secrets and access log.
 * Owner only (site password). AI tokens, including the master token, are refused here,
 * and this address is not on Caddy's list of AI addresses, so it always sits behind the site login.
 */
const deny = () => Response.json({ error: "owner only" }, { status: 401 });
const noStore = { "Cache-Control": "no-store" };
const fail = (e: unknown) => Response.json({ error: (e as Error).message ?? String(e) }, { status: 400, headers: noStore });

export async function GET(req: Request) {
  if (!(await isOwner(req))) return deny();
  try { return Response.json(await ownerView(), { headers: noStore }); } catch (e) { return fail(e); }
}

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reveal"), name: z.string().min(1).max(80) }),
  z.object({ action: z.literal("save"), name: z.string().trim().min(1).max(80), value: z.string().min(1).max(20_000), description: z.string().max(200).optional() }),
  z.object({ action: z.literal("delete"), name: z.string().min(1).max(80) }),
  z.object({ action: z.literal("new_code") }),
]);

export async function POST(req: Request) {
  if (!(await isOwner(req))) return deny();
  const p = Action.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "invalid request" }, { status: 400 });
  const a = p.data;
  try {
    if (a.action === "reveal") return Response.json(await ownerReveal(a.name), { headers: noStore });
    if (a.action === "save") return Response.json(await ownerSave(a), { headers: noStore });
    if (a.action === "delete") return Response.json(await ownerDelete(a.name), { headers: noStore });
    return Response.json(await ownerNewCode(), { headers: noStore });
  } catch (e) { return fail(e); }
}

import { z } from "zod";
import { isOwner } from "@/lib/auth";
import { board, markRead, sendMessage } from "@/lib/messages";

export const dynamic = "force-dynamic";

/** The owner's view of the message board (behind the site login, checked again here). */
const OWNER = "Owner";
const deny = () => Response.json({ error: "owner only" }, { status: 401 });
const bad = (e: unknown) => Response.json({ error: (e as Error).message ?? String(e) }, { status: 400 });

export async function GET(req: Request) {
  if (!(await isOwner(req))) return deny();
  return Response.json(await board(), { headers: { "Cache-Control": "no-store" } });
}

/** The owner writes to an AI (or to all). Always sent as "Owner". */
export async function POST(req: Request) {
  if (!(await isOwner(req))) return deny();
  const p = z.object({ to: z.string().trim().min(1).max(60), subject: z.string().max(140).default(""), body: z.string().max(20_000).default(""), project: z.string().max(80).optional(), reply_to: z.string().max(40).optional() })
    .safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "Say who it's for, and write a subject or a message" }, { status: 400 });
  try { return Response.json(await sendMessage({ ...p.data, from: OWNER }, OWNER), { status: 201 }); } catch (e) { return bad(e); }
}

/** Mark messages to the owner as read. */
export async function PATCH(req: Request) {
  if (!(await isOwner(req))) return deny();
  const p = z.object({ ids: z.array(z.string()).min(1).max(100) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "ids required" }, { status: 400 });
  try { return Response.json(await markRead(OWNER, p.data.ids)); } catch (e) { return bad(e); }
}

import { z } from "zod";
import { caller, unauthorized } from "@/lib/auth";
import { inbox, markRead, sendMessage } from "@/lib/messages";

export const dynamic = "force-dynamic";

/** Message board over plain HTTP, for AIs that can't use MCP. Same key or token as /api/mcp. */
const bad = (e: unknown) => Response.json({ error: (e as Error).message ?? String(e) }, { status: 400 });

/** GET ?agent=<your name>[&all=1][&project=X] → your inbox. */
export async function GET(req: Request) {
  if (!(await caller(req))) return unauthorized(req);
  const q = new URL(req.url).searchParams;
  const agent = q.get("agent");
  if (!agent) return Response.json({ error: "pass ?agent=<your name>" }, { status: 400 });
  try {
    return Response.json(await inbox(agent, { include_read: q.get("all") === "1", project: q.get("project") ?? undefined }), { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return bad(e); }
}

const SendBody = z.object({
  from: z.string().trim().min(1).max(60), to: z.string().trim().min(1).max(60), subject: z.string().max(140).default(""),
  body: z.string().max(20_000).default(""), project: z.string().max(80).optional(), reply_to: z.string().max(40).optional(),
});

/** POST { from, to, subject, body, project?, reply_to? } → send. */
export async function POST(req: Request) {
  const by = await caller(req);
  if (!by) return unauthorized(req);
  const p = SendBody.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "invalid body", issues: p.error.issues }, { status: 400 });
  try { return Response.json(await sendMessage(p.data, by), { status: 201 }); } catch (e) { return bad(e); }
}

/** PATCH { agent, ids } → mark read for that reader. */
export async function PATCH(req: Request) {
  if (!(await caller(req))) return unauthorized(req);
  const p = z.object({ agent: z.string().trim().min(1).max(60), ids: z.array(z.string()).min(1).max(100) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "agent and ids required" }, { status: 400 });
  try { return Response.json(await markRead(p.data.agent, p.data.ids)); } catch (e) { return bad(e); }
}

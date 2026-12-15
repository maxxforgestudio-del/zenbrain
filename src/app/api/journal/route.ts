import { z } from "zod";
import { listProjects, readLog, readProject, writeLog } from "@/lib/journal";
import { authorized, unauthorized } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** GET ?project=X → handoff brief as Markdown (for AIs that can only fetch URLs). GET with no project → projects + recent log. */
export async function GET(req: Request) {
  if (!(await authorized(req))) return unauthorized(req);
  const project = new URL(req.url).searchParams.get("project");
  if (!project) return Response.json({ projects: await listProjects(), recent: await readLog({ limit: 15 }) });
  try {
    const p = await readProject(project);
    const log = p.recent_log.map((e) => `- ${e.date} · ${e.agent} — ${e.summary}`).join("\n");
    return new Response(`${p.brief}\n\n## Recent AI log\n\n${log || "_(none yet)_"}\n`, { headers: { "content-type": "text/markdown; charset=utf-8" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 404 });
  }
}

const Entry = z.object({
  agent: z.string().min(1).max(60), title: z.string().min(1).max(120), summary: z.string().min(1).max(8000),
  project: z.string().max(80).optional(), details: z.string().max(40_000).optional(),
  decisions: z.array(z.string()).max(30).optional(), do: z.array(z.string()).max(30).optional(),
  dont: z.array(z.string()).max(30).optional(), next: z.array(z.string()).max(30).optional(), tags: z.array(z.string()).max(12).optional(),
});

/** POST a journal entry — same shape as the MCP ai_log tool. */
export async function POST(req: Request) {
  if (!(await authorized(req))) return unauthorized(req);
  const parsed = Entry.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body", issues: parsed.error.issues }, { status: 400 });
  return Response.json(await writeLog(parsed.data), { status: 201 });
}

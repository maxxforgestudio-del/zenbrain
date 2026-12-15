import { z } from "zod";
import { isOwner } from "@/lib/auth";
import { listProjects, projectSummaries, updateProject } from "@/lib/journal";

export const dynamic = "force-dynamic";

/** Dashboard Projects view (behind the site login, like the rest of the dashboard). */
export async function GET() {
  return Response.json(await projectSummaries(), { headers: { "Cache-Control": "no-store" } });
}

/** Start a new project brief from the dashboard. */
export async function POST(req: Request) {
  if (!(await isOwner(req))) return Response.json({ error: "owner only" }, { status: 401 });
  const p = z.object({ project: z.string().trim().min(1).max(70), overview: z.string().trim().max(2000).optional() }).safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: "project name required" }, { status: 400 });
  const exists = (await listProjects()).some((x) => x.project.toLowerCase() === p.data.project.toLowerCase());
  if (exists) return Response.json({ error: "A project with that name already exists" }, { status: 409 });
  const r = await updateProject({ project: p.data.project, section: "Overview", content: p.data.overview || "_(empty)_", agent: "Owner", mode: "replace" });
  return Response.json(r, { status: 201 });
}

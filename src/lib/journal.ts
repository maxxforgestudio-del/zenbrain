import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import matter from "gray-matter";
import { readNote, writeNote } from "./sealed";
import { VAULT_DIR } from "./vault";

/**
 * The AI journal: a shared notebook every AI client writes to.
 *  - 06-AI-Notes/Projects/<Project>.md  — living handoff brief (Overview, Status, Decisions, Do, Don't, Next steps, Activity)
 *  - 06-AI-Notes/Log/<date time> <agent> - <title>.md — one entry per work session
 */
const ROOT = () => path.join(/*turbopackIgnore: true*/ VAULT_DIR, "06-AI-Notes");
const PROJECTS = () => path.join(ROOT(), "Projects");
const LOG = () => path.join(ROOT(), "Log");

export const SECTIONS = ["Overview", "Status", "Decisions", "Do", "Don't", "Next steps", "Activity"] as const;
export type Section = (typeof SECTIONS)[number];

const clean = (s: string, max = 70) => s.replace(/[\\/:*?"<>|#^[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const slugTag = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const stamp = () => {
  const d = new Date();
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16).replace(":", ""), iso: d.toISOString() };
};
const inside = (file: string) => {
  if (!path.resolve(file).startsWith(ROOT() + path.sep)) throw new Error("Refusing to write outside the AI notes folder");
  return file;
};

function splitSections(body: string) {
  const out = new Map<string, string>();
  const parts = body.split(/^## /m);
  out.set("__head", parts[0]);
  for (const p of parts.slice(1)) {
    const nl = p.indexOf("\n");
    out.set(p.slice(0, nl === -1 ? undefined : nl).trim(), nl === -1 ? "" : p.slice(nl + 1).trim());
  }
  return out;
}
function joinSections(s: Map<string, string>) {
  const head = (s.get("__head") ?? "").trimEnd();
  const rest = [...s].filter(([k]) => k !== "__head").map(([k, v]) => `## ${k}\n\n${v || "_(empty)_"}\n`);
  return `${head}\n\n${rest.join("\n")}`;
}

export async function listProjects() {
  const files = await fs.readdir(PROJECTS()).catch(() => [] as string[]);
  return Promise.all(files.filter((f) => f.endsWith(".md")).map(async (f) => {
    const { data } = matter(await readNote(path.join(PROJECTS(), f)));
    return { project: f.replace(/\.md$/, ""), updated: data.updated ? String(data.updated).slice(0, 10) : null, last_agent: data.last_agent ?? null };
  }));
}

/** Project cards for the dashboard's Projects view: status, open next steps and last activity per project. */
export async function projectSummaries() {
  const files = await fs.readdir(PROJECTS()).catch(() => [] as string[]);
  const out = await Promise.all(files.filter((f) => f.endsWith(".md")).map(async (f) => {
    const { data, content } = matter(await readNote(path.join(PROJECTS(), f)));
    const sec = splitSections(content);
    const lines = (k: string) => (sec.get(k) ?? "").split("\n").map((l) => l.trim()).filter((l) => l && l !== "_(empty)_");
    const strip = (l: string) => l.replace(/^[-*]\s+(\[[ x]\]\s+)?/i, "").replace(/\s*_\([^)]*\)_\s*$/, "").trim();
    const name = f.replace(/\.md$/, "");
    return {
      project: name,
      id: `06-AI-Notes/Projects/${name}`,
      updated: data.updated ? String(data.updated).slice(0, 10) : null,
      last_agent: (data.last_agent as string) ?? null,
      overview: strip(lines("Overview")[0] ?? ""),
      status: lines("Status").slice(0, 3).map(strip),
      next: lines("Next steps").filter((l) => /^[-*]\s+\[ \]/.test(l)).map(strip),
      sessions: lines("Activity").length,
    };
  }));
  return out.sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? "") || a.project.localeCompare(b.project));
}

async function ensureProject(project: string, agent: string) {
  const name = clean(project);
  if (!name) throw new Error("project name required");
  const file = inside(path.join(PROJECTS(), `${name}.md`));
  await fs.mkdir(PROJECTS(), { recursive: true });
  const exists = await fs.stat(file).then(() => true, () => false);
  if (!exists) {
    const { date } = stamp();
    const body = `# ${name}\n\nLiving handoff brief. Any AI picking up this project: read this first, follow Do / Don't, and add to Activity when you finish.\n\n` +
      SECTIONS.map((s) => `## ${s}\n\n_(empty)_\n`).join("\n");
    await writeNote(file, matter.stringify(body, { title: name, tags: ["project", "handoff", slugTag(name)], created: date, updated: date, last_agent: agent }), { flag: "wx" });
  }
  return { name, file };
}

export async function readProject(project: string) {
  const { name, file } = await ensureProjectReadOnly(project);
  const src = await readNote(file);
  const recent = await readLog({ project: name, limit: 8 });
  return { project: name, brief: src, recent_log: recent };
}
async function ensureProjectReadOnly(project: string) {
  const name = clean(project);
  const file = path.join(PROJECTS(), `${name}.md`);
  if (!(await fs.stat(file).then(() => true, () => false))) {
    const known = (await listProjects()).map((p) => p.project);
    throw new Error(`No project "${name}". Known projects: ${known.join(", ") || "none yet"}. Create one with project_update.`);
  }
  return { name, file };
}

export async function updateProject(input: { project: string; section: Section; content: string; agent: string; mode?: "append" | "replace" }) {
  const { name, file } = await ensureProject(input.project, input.agent);
  const { data, content } = matter(await readNote(file));
  const sections = splitSections(content);
  const prev = sections.get(input.section) ?? "";
  const { date } = stamp();
  const addition = input.content.trim();
  const next = input.mode === "replace" || !prev || prev === "_(empty)_" ? addition : `${prev}\n${addition}`;
  sections.set(input.section, next);
  await writeNote(file, matter.stringify(joinSections(sections), { ...data, updated: date, last_agent: input.agent }));
  return { project: name, section: input.section, mode: input.mode ?? "append" };
}

export type LogInput = {
  agent: string; title: string; summary: string; project?: string;
  details?: string; decisions?: string[]; do?: string[]; dont?: string[]; next?: string[]; tags?: string[];
};

export async function writeLog(input: LogInput) {
  const { date, time, iso } = stamp();
  const agent = clean(input.agent, 40) || "Unknown AI";
  const title = clean(input.title, 60) || "Session notes";
  await fs.mkdir(LOG(), { recursive: true });
  let file = inside(path.join(LOG(), `${date} ${time} ${agent} - ${title}.md`));
  for (let i = 2; await fs.stat(file).then(() => true, () => false); i++) file = inside(path.join(LOG(), `${date} ${time} ${agent} - ${title} ${i}.md`));
  const entryName = path.basename(file, ".md");
  const project = input.project ? (await ensureProject(input.project, agent)).name : null;
  const list = (h: string, xs?: string[]) => (xs?.length ? `\n## ${h}\n\n${xs.map((x) => `- ${x}`).join("\n")}\n` : "");
  const body = `# ${title}\n\n**Agent:** ${agent}  \n**When:** ${iso.replace("T", " ").slice(0, 16)} UTC${project ? `  \n**Project:** [[${project}]]` : ""}\n\n${input.summary.trim()}\n` +
    (input.details ? `\n## Details\n\n${input.details.trim()}\n` : "") +
    list("Decisions", input.decisions) + list("Do", input.do) + list("Don't", input.dont) + list("Next steps", input.next);
  const tags = [...new Set(["ai-log", slugTag(agent), ...(project ? [slugTag(project)] : []), ...(input.tags ?? []).map(slugTag)])].filter(Boolean);
  await writeNote(file, matter.stringify(body, { title: entryName, agent, project, tags, created: date, updated: date }), { flag: "wx" });

  if (project) {
    const line = `- ${date} · ${agent} · [[${entryName}]] — ${input.summary.trim().split("\n")[0].slice(0, 160)}`;
    await updateProject({ project, section: "Activity", content: line, agent });
    if (input.decisions?.length) await updateProject({ project, section: "Decisions", content: input.decisions.map((d) => `- ${d} _(${agent}, ${date})_`).join("\n"), agent });
    if (input.do?.length) await updateProject({ project, section: "Do", content: input.do.map((d) => `- ${d}`).join("\n"), agent });
    if (input.dont?.length) await updateProject({ project, section: "Don't", content: input.dont.map((d) => `- ${d}`).join("\n"), agent });
    if (input.next?.length) await updateProject({ project, section: "Next steps", content: input.next.map((d) => `- [ ] ${d} _(${agent})_`).join("\n"), agent });
  }
  return { entry: `06-AI-Notes/Log/${entryName}`, project };
}

export async function readLog(filter: { project?: string; agent?: string; limit?: number } = {}) {
  const files = (await fs.readdir(LOG()).catch(() => [] as string[])).filter((f) => f.endsWith(".md")).sort().reverse();
  const out: { entry: string; agent: string; project: string | null; date: string; summary: string }[] = [];
  for (const f of files) {
    if (out.length >= (filter.limit ?? 20)) break;
    const { data, content } = matter(await readNote(path.join(LOG(), f)));
    if (filter.project && clean(String(data.project ?? "")).toLowerCase() !== clean(filter.project).toLowerCase()) continue;
    if (filter.agent && String(data.agent ?? "").toLowerCase() !== filter.agent.toLowerCase()) continue;
    const summary = content.split("\n").filter((l) => l.trim() && !l.startsWith("#") && !l.startsWith("**")).slice(0, 2).join(" ").slice(0, 280);
    out.push({ entry: `06-AI-Notes/Log/${f.replace(/\.md$/, "")}`, agent: String(data.agent ?? ""), project: (data.project as string) ?? null, date: String(data.created ?? "").slice(0, 10), summary });
  }
  return out;
}

export const AI_INSTRUCTIONS = `ZenBrain is the user's shared second brain. Every AI they use reads and writes the same Markdown vault, so work can move between AIs without losing context.

When you start, call message_inbox with your name. Other AIs and the owner leave you messages and instructions there. Act on what applies, then call message_mark_read. To pass something on to another AI, use message_send, addressed to that AI's name or to "all".

When you start work on a project:
1. Call project_list, then project_read for the project. Follow its Do / Don't and pick up its Next steps.
2. Use vault_search / vault_read for background notes.

While you work, record lasting decisions with project_update (section "Decisions", "Do", "Don't", "Status" or "Overview").

Before you finish, ALWAYS call ai_log with your agent name (the name of the app you run in), the project, a one-paragraph summary of what you did, and any decisions, do / don't lessons and next steps. This is how the next AI knows what happened.

Never store passwords, API keys or tokens in the vault, in messages or in logs. Save them with secret_save instead. To read one, ask the owner for the current access code and call secret_get; each code works once.`;

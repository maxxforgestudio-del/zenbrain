import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import matter from "gray-matter";
import { readNote, writeNote } from "./sealed";
import { DOMAINS, isDomain, type DomainId, type Edge, type Graph, type Note } from "./domains";

export const VAULT_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.VAULT_DIR ?? path.join(process.cwd(), "sample-vault"));

const WIKI = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  let entries: import("node:fs").Dirent[] = [];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory() && p === path.join(VAULT_DIR, "06-AI-Notes", "Messages")) continue; // read through the message tools, not the sky
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.name.endsWith(".md")) out.push(p);
  }
  return out;
}

const toId = (abs: string) => path.relative(VAULT_DIR, abs).replace(/\\/g, "/").replace(/\.md$/, "");

function toDateString(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** Read and cross-link every note in the vault. Cheap enough for thousands of notes. */
export async function loadVault(): Promise<Note[]> {
  const files = await walk(VAULT_DIR);
  const raw = await Promise.all(files.map(async (f) => {
    const [src, stat] = await Promise.all([readNote(f), fs.stat(f)]);
    const { data, content } = matter(src);
    const id = toId(f);
    const domain = id.split("/")[0];
    if (!isDomain(domain)) return null;
    const title = typeof data.title === "string" ? data.title : path.basename(id);
    const tags = Array.isArray(data.tags) ? data.tags.map(String) : typeof data.tags === "string" ? data.tags.split(/[,\s]+/).filter(Boolean) : [];
    const rawLinks = [...content.matchAll(WIKI)].map((m) => m[1].trim());
    const updated = toDateString(data.updated) ?? stat.mtime.toISOString().slice(0, 10);
    return { id, title, domain: domain as DomainId, tags, updated, rawLinks, body: content, frontmatter: data };
  }));
  const notes = raw.filter((n): n is NonNullable<typeof n> => n !== null);

  const byKey = new Map<string, string>();
  for (const n of notes) {
    byKey.set(n.title.toLowerCase(), n.id);
    byKey.set(path.basename(n.id).toLowerCase(), n.id);
    byKey.set(n.id.toLowerCase(), n.id);
  }
  const links = new Map(notes.map((n) => [n.id, [...new Set(n.rawLinks.map((l) => byKey.get(l.toLowerCase())).filter((x): x is string => !!x && x !== n.id))]]));
  const backlinks = new Map<string, string[]>(notes.map((n) => [n.id, []]));
  for (const [src, outs] of links) for (const t of outs) backlinks.get(t)?.push(src);

  const now = Date.now();
  const maxDeg = Math.max(1, ...notes.map((n) => links.get(n.id)!.length + backlinks.get(n.id)!.length));
  return notes.map(({ rawLinks: _r, ...n }) => {
    const deg = links.get(n.id)!.length + backlinks.get(n.id)!.length;
    const ageDays = n.updated ? (now - new Date(n.updated).getTime()) / 86_400_000 : 365;
    const recency = Math.max(0, 1 - ageDays / 30);
    const excerpt = n.body.replace(/^#.*$/m, "").replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "").replace(/\|?-{3,}\|?/g, "").replace(/[#>*`|[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
    return { ...n, links: links.get(n.id)!, backlinks: backlinks.get(n.id)!, weight: +(0.65 * (deg / maxDeg) + 0.35 * recency).toFixed(3), excerpt };
  });
}

export async function getGraph(): Promise<Graph> {
  const notes = await loadVault();
  const edges: Edge[] = [];
  const seen = new Set<string>();
  const key = (a: string, b: string) => (a < b ? `${a}::${b}` : `${b}::${a}`);
  for (const n of notes) for (const t of n.links) {
    const k = key(n.id, t);
    if (!seen.has(k)) { seen.add(k); edges.push({ source: n.id, target: t, kind: "link" }); }
  }
  // Shared-tag arcs: only pairs sharing 2+ tags that aren't already linked, to keep the sky calm.
  for (let i = 0; i < notes.length; i++) for (let j = i + 1; j < notes.length; j++) {
    const a = notes[i], b = notes[j];
    const shared = a.tags.filter((t) => b.tags.includes(t));
    const k = key(a.id, b.id);
    if (shared.length >= 2 && !seen.has(k)) { seen.add(k); edges.push({ source: a.id, target: b.id, kind: "tag" }); }
  }
  return { notes: notes.map(({ body: _b, frontmatter: _f, ...s }) => s), edges };
}

export async function getNote(id: string): Promise<Note | null> {
  return (await loadVault()).find((n) => n.id === id) ?? null;
}

export async function searchNotes(q: string, limit = 20) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const notes = await loadVault();
  return notes
    .map((n) => {
      const title = n.title.toLowerCase(), body = n.body.toLowerCase(), tags = n.tags.join(" ").toLowerCase();
      let score = 0;
      for (const t of terms) {
        if (!title.includes(t) && !body.includes(t) && !tags.includes(t)) return null;
        score += (title.includes(t) ? 5 : 0) + (tags.includes(t) ? 3 : 0) + Math.min(3, body.split(t).length - 1);
      }
      return { id: n.id, title: n.title, domain: n.domain, excerpt: n.excerpt, score };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

const slug = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

/** Write a new note into a domain folder. Never writes outside VAULT_DIR. */
export async function captureNote(input: { text: string; domain: string; title?: string; tags?: string[] }) {
  if (!isDomain(input.domain)) throw new Error(`Unknown domain: ${input.domain}`);
  const today = new Date().toISOString().slice(0, 10);
  const firstLine = input.text.split("\n")[0].replace(/^#+\s*/, "");
  let title = slug(input.title || firstLine.split(/[.:!?]/)[0].split(/\s+/).slice(0, 8).join(" ")) || `Capture ${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const dir = path.join(VAULT_DIR, input.domain);
  await fs.mkdir(dir, { recursive: true });
  let file = path.join(dir, `${title}.md`);
  for (let i = 2; await fs.stat(file).then(() => true, () => false); i++) file = path.join(dir, `${title} ${i}.md`);
  title = path.basename(file, ".md");
  if (!file.startsWith(VAULT_DIR + path.sep)) throw new Error("Refusing to write outside the vault");
  const tags = [...new Set(["capture", ...(input.tags ?? [])])];
  const doc = matter.stringify(`# ${title}\n\n${input.text.trim()}\n`, { title, tags, created: today, updated: today, source: "zenbrain-capture" });
  await writeNote(file, doc, { flag: "wx" });
  return { id: toId(file), title, domain: input.domain };
}

export { DOMAINS };

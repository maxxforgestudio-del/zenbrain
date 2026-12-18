import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import matter from "gray-matter";
import { readNote, writeNote } from "./sealed";
import { VAULT_DIR } from "./vault";

/**
 * Message board: notes the AIs (and the owner) leave for each other.
 *
 * One sealed note per message in 06-AI-Notes/Messages/. The file name is only a date and a random id,
 * because file names are not encrypted; sender, recipient, subject and text live inside the note.
 * A message goes to one named AI or to "all". Each reader marks it read for itself, so a message
 * to "all" stays unread for every AI until that AI has read it.
 */
export const MESSAGES_DIR = () => path.join(/*turbopackIgnore: true*/ VAULT_DIR, "06-AI-Notes", "Messages");
export const EVERYONE = "all";

/** Names compare loosely: "Writing Assistant", "writing-assistant" and "WritingAssistant" are the same reader. */
export const sameName = (a: string, b: string) => norm(a) === norm(b);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const tidy = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const ID = /^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{4} [a-f0-9]{8}$/;

export type Message = {
  id: string; from: string; to: string; subject: string; body: string; project: string | null;
  reply_to: string | null; sent: string; read_by: { name: string; at: string }[]; via: string | null;
};

const fileFor = (id: string) => {
  if (!ID.test(id)) throw new Error(`Not a message id: ${id}`);
  const file = path.join(MESSAGES_DIR(), `${id}.md`);
  if (!path.resolve(file).startsWith(MESSAGES_DIR() + path.sep)) throw new Error("Refusing to use a file outside the messages folder");
  return file;
};

async function load(id: string): Promise<Message> {
  const { data, content } = matter(await readNote(fileFor(id)));
  return {
    id, from: String(data.from ?? ""), to: String(data.to ?? EVERYONE), subject: String(data.subject ?? ""),
    body: content.trim(), project: (data.project as string) || null, reply_to: (data.reply_to as string) || null,
    sent: String(data.sent ?? ""), via: (data.via as string) || null,
    read_by: Array.isArray(data.read_by) ? data.read_by.map((r: { name?: unknown; at?: unknown }) => ({ name: String(r?.name ?? ""), at: String(r?.at ?? "") })) : [],
  };
}

async function save(m: Message, flag?: "wx") {
  const front = { title: m.subject || "Message", tags: ["ai-message"], from: m.from, to: m.to, subject: m.subject, project: m.project, reply_to: m.reply_to, sent: m.sent, via: m.via, read_by: m.read_by };
  await writeNote(fileFor(m.id), matter.stringify(`${m.body}\n`, front), flag ? { flag } : undefined);
}

export async function sendMessage(input: { from: string; to: string; subject: string; body: string; project?: string; reply_to?: string }, via: string | null = null) {
  const from = tidy(input.from, 60), to = tidy(input.to, 60) || EVERYONE, subject = tidy(input.subject, 140), body = input.body.trim().slice(0, 20_000);
  if (!from) throw new Error("from is required: your own name (the app you run in)");
  if (!subject && !body) throw new Error("A message needs a subject or a body");
  if (input.reply_to) await load(input.reply_to); // must exist
  await fs.mkdir(MESSAGES_DIR(), { recursive: true });
  const t = new Date().toISOString();
  const id = `${t.slice(0, 10)} ${t.slice(11, 16).replace(":", "")} ${crypto.randomBytes(4).toString("hex")}`;
  const m: Message = { id, from, to: sameName(to, EVERYONE) ? EVERYONE : to, subject, body, project: input.project ? tidy(input.project, 80) : null, reply_to: input.reply_to ?? null, sent: t, read_by: [], via };
  await save(m, "wx");
  return { id, to: m.to, sent: t };
}

async function all(): Promise<Message[]> {
  const files = await fs.readdir(MESSAGES_DIR()).catch(() => [] as string[]);
  const ids = files.filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).filter((id) => ID.test(id)).sort().reverse();
  return (await Promise.all(ids.map((id) => load(id).catch(() => null)))).filter((m): m is Message => m !== null);
}

const isFor = (m: Message, reader: string) => sameName(m.to, reader) || (m.to === EVERYONE && !sameName(m.from, reader));
const readBy = (m: Message, reader: string) => m.read_by.some((r) => sameName(r.name, reader));

/** An AI's inbox: messages to it or to everyone (not its own), unread first unless include_read. */
export async function inbox(reader: string, opts: { include_read?: boolean; limit?: number; project?: string } = {}) {
  const name = tidy(reader, 60);
  if (!name) throw new Error("agent is required: your own name (the app you run in)");
  const mine = (await all()).filter((m) => isFor(m, name) && (!opts.project || sameName(m.project ?? "", opts.project)));
  const unread = mine.filter((m) => !readBy(m, name));
  const shown = (opts.include_read ? mine : unread).slice(0, opts.limit ?? 20);
  return { agent: name, unread: unread.length, messages: shown.map((m) => ({ ...m, read: readBy(m, name) })) };
}

/** Mark messages read for one reader. Only messages addressed to that reader (or to all) can be marked. */
export async function markRead(reader: string, ids: string[]) {
  const name = tidy(reader, 60);
  if (!name) throw new Error("agent is required");
  const done: string[] = [], skipped: { id: string; why: string }[] = [];
  for (const id of [...new Set(ids)].slice(0, 100)) {
    let m: Message;
    try { m = await load(id); } catch { skipped.push({ id, why: "not found" }); continue; }
    if (!isFor(m, name)) { skipped.push({ id, why: `addressed to ${m.to}, not ${name}` }); continue; }
    if (!readBy(m, name)) { m.read_by.push({ name, at: new Date().toISOString() }); await save(m); }
    done.push(id);
  }
  return { agent: name, marked_read: done, skipped };
}

/** Everything, newest first, for the owner's dashboard. */
export async function board(limit = 200) {
  const list = (await all()).slice(0, limit);
  const names = new Set<string>();
  for (const m of list) { names.add(m.from); if (m.to !== EVERYONE) names.add(m.to); }
  return { messages: list, names: [...names].filter(Boolean).sort((a, b) => a.localeCompare(b)) };
}

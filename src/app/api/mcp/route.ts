import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { captureNote, getGraph, getNote, searchNotes } from "@/lib/vault";
import { recall, retain } from "@/lib/hindsight";
import { DOMAINS } from "@/lib/domains";
import { AI_INSTRUCTIONS, SECTIONS, listProjects, readLog, readProject, updateProject, writeLog } from "@/lib/journal";
import { caller, unauthorized } from "@/lib/auth";
import { inbox, markRead, sendMessage } from "@/lib/messages";
import { getSecrets, listSecrets, saveSecret } from "@/lib/secrets";

export const dynamic = "force-dynamic";

/** Tool hints so apps like ChatGPT know which tools only read and which write (none delete). */
const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

const text = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });

function buildServer(via: string) {
  const server = new McpServer({ name: "zenbrain", version: "0.4.0" }, { instructions: AI_INSTRUCTIONS });
  server.registerTool("vault_search", {
    annotations: READ,
    description: "Full-text search across the ZenBrain Markdown vault. Returns note ids, titles and excerpts.",
    inputSchema: { query: z.string() },
  }, async ({ query }) => text(await searchNotes(query)));
  server.registerTool("vault_read", {
    annotations: READ,
    description: "Read one vault note (Markdown body, frontmatter, links, backlinks) by id, e.g. '01-Studio/Q1 Release Roadmap'.",
    inputSchema: { id: z.string() },
  }, async ({ id }) => { const n = await getNote(id); return n ? text(n) : text(`Note not found: ${id}`); });
  server.registerTool("vault_list", {
    annotations: READ,
    description: "List every note in the vault with its domain, tags and links.",
    inputSchema: {},
  }, async () => text((await getGraph()).notes.map(({ id, domain, tags, links }) => ({ id, domain, tags, links }))));
  server.registerTool("memory_capture", {
    annotations: WRITE,
    description: `Save a new memory as a Markdown note in the vault and sync it to Hindsight. Domains: ${DOMAINS.map((d) => d.id).join(", ")}.`,
    inputSchema: { text: z.string(), domain: z.enum(DOMAINS.map((d) => d.id) as [string, ...string[]]), title: z.string().optional(), tags: z.array(z.string()).optional() },
  }, async (args) => {
    const note = await captureNote(args);
    return text({ note, hindsight: await retain(args.text, { note: note.id, domain: note.domain }) });
  });
  server.registerTool("memory_recall", {
    annotations: READ,
    description: "Semantic recall from Hindsight long-term memory, with vault keyword search as a fallback.",
    inputSchema: { query: z.string() },
  }, async ({ query }) => {
    const h = await recall(query);
    return text(h.ok ? { source: "hindsight", results: h.results } : { source: "vault", note: h.reason, results: await searchNotes(query) });
  });
  server.registerTool("project_list", {
    annotations: READ,
    description: "List projects that have a handoff brief. Start here when picking up work.",
    inputSchema: {},
  }, async () => text(await listProjects()));
  server.registerTool("project_read", {
    annotations: READ,
    description: "Read a project's handoff brief (Overview, Status, Decisions, Do, Don't, Next steps, Activity) plus the latest AI log entries for it. Read this before working on a project.",
    inputSchema: { project: z.string() },
  }, async ({ project }) => { try { return text(await readProject(project)); } catch (e) { return text((e as Error).message); } });
  server.registerTool("project_update", {
    annotations: WRITE,
    description: "Add to (default) or replace one section of a project's handoff brief. Creates the project if it doesn't exist. Use for lasting facts: decisions, rules (Do / Don't), status, overview.",
    inputSchema: { project: z.string(), section: z.enum(SECTIONS), content: z.string(), agent: z.string().describe("Your name (the app you run in)"), mode: z.enum(["append", "replace"]).optional() },
  }, async (args) => text(await updateProject(args)));
  server.registerTool("ai_log", {
    annotations: WRITE,
    description: "Write a journal entry about what you did this session. Call this before you finish. Decisions, do / don't and next steps are also copied into the project's brief.",
    inputSchema: {
      agent: z.string().describe("Your name (the app you run in)"),
      title: z.string().describe("Short title for this session"),
      summary: z.string().describe("One paragraph: what you did and where it stands"),
      project: z.string().optional(),
      details: z.string().optional(),
      decisions: z.array(z.string()).optional(),
      do: z.array(z.string()).optional().describe("Things the next AI should do / keep doing"),
      dont: z.array(z.string()).optional().describe("Things the next AI should avoid, with why"),
      next: z.array(z.string()).optional().describe("Open next steps"),
      tags: z.array(z.string()).optional(),
    },
  }, async (args) => text(await writeLog(args)));
  server.registerTool("ai_log_read", {
    annotations: READ,
    description: "Read recent AI journal entries, optionally filtered by project or agent.",
    inputSchema: { project: z.string().optional(), agent: z.string().optional(), limit: z.number().int().min(1).max(50).optional() },
  }, async (args) => text(await readLog(args)));
  server.registerTool("message_send", {
    annotations: WRITE,
    description: "Leave a message or instruction for another AI (or for the owner). Address it to one AI by the name it uses in its log entries, to 'Owner', or to 'all'. The recipient sees it with message_inbox.",
    inputSchema: {
      from: z.string().describe("Your own name (the app you run in)"),
      to: z.string().describe("Who it's for: an AI's name, 'Owner', or 'all'"),
      subject: z.string().describe("One line saying what it's about"),
      body: z.string().describe("The message or instructions"),
      project: z.string().optional().describe("Project it belongs to, if any"),
      reply_to: z.string().optional().describe("Id of the message you're answering"),
    },
  }, async (args) => { try { return text(await sendMessage(args, via)); } catch (e) { return text((e as Error).message); } });
  server.registerTool("message_inbox", {
    annotations: READ,
    description: "Your messages from other AIs and the owner: ones addressed to you or to 'all'. Unread only unless include_read. Check this when you start work, act on what applies, then call message_mark_read.",
    inputSchema: {
      agent: z.string().describe("Your own name (the app you run in)"),
      include_read: z.boolean().optional(), project: z.string().optional(), limit: z.number().int().min(1).max(100).optional(),
    },
  }, async ({ agent, ...opts }) => { try { return text(await inbox(agent, opts)); } catch (e) { return text((e as Error).message); } });
  server.registerTool("message_mark_read", {
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    description: "Mark messages from message_inbox as read for you, so you don't see them again. Other AIs keep their own read status.",
    inputSchema: { agent: z.string().describe("Your own name, the same one you used for message_inbox"), ids: z.array(z.string()).min(1).max(100) },
  }, async ({ agent, ids }) => { try { return text(await markRead(agent, ids)); } catch (e) { return text((e as Error).message); } });
  server.registerTool("secret_list", {
    annotations: READ,
    description: "List the names of stored secrets (passwords, keys, passcodes). Values are never shown here; use secret_get with the owner's code.",
    inputSchema: {},
  }, async () => { try { return text(await listSecrets()); } catch (e) { return text((e as Error).message); } });
  server.registerTool("secret_get", {
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    description: "Read one or more secrets. Needs the owner's current access code: ask the owner for it. Each code works for one call and is then replaced. Never copy secret values into notes, messages, logs or files.",
    inputSchema: {
      names: z.array(z.string()).min(1).max(20).describe("Secret names from secret_list"),
      code: z.string().describe("The access code the owner gave you"),
      agent: z.string().describe("Your own name (the app you run in)"),
    },
  }, async (args) => { try { return text(await getSecrets(args, via)); } catch (e) { return text((e as Error).message); } });
  server.registerTool("secret_save", {
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    description: "Store a secret (password, API key, passcode) safely instead of writing it in a note. New names need no code; replacing an existing secret needs the owner's current access code.",
    inputSchema: {
      name: z.string().describe("A clear name, e.g. 'Stripe test key'"),
      value: z.string().describe("The secret itself"),
      description: z.string().optional().describe("What it's for (no secret values here)"),
      agent: z.string().describe("Your own name (the app you run in)"),
      code: z.string().optional().describe("Only when replacing an existing secret: the owner's current access code"),
    },
  }, async (args) => { try { return text(await saveSecret(args, via)); } catch (e) { return text((e as Error).message); } });
  return server;
}

async function handle(req: Request) {
  const who = await caller(req);
  if (!who) { console.log(`[oauth] mcp 401 ${req.method} ua="${(req.headers.get("user-agent") ?? "-").slice(0, 80)}"`); return unauthorized(req); }
  const server = buildServer(who);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(req);
}

export { handle as GET, handle as POST, handle as DELETE };

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { captureNote, getGraph, getNote, searchNotes } from "@/lib/vault";
import { recall, retain } from "@/lib/hindsight";
import { DOMAINS } from "@/lib/domains";
import { AI_INSTRUCTIONS, SECTIONS, listProjects, readLog, readProject, updateProject, writeLog } from "@/lib/journal";
import { authorized, unauthorized } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Tool hints so apps like ChatGPT know which tools only read and which write (none delete). */
const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

const text = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });

function buildServer() {
  const server = new McpServer({ name: "zenbrain", version: "0.3.0" }, { instructions: AI_INSTRUCTIONS });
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
  return server;
}

async function handle(req: Request) {
  if (!(await authorized(req))) { console.log(`[oauth] mcp 401 ${req.method} ua="${(req.headers.get("user-agent") ?? "-").slice(0, 80)}"`); return unauthorized(req); }
  const server = buildServer();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(req);
}

export { handle as GET, handle as POST, handle as DELETE };

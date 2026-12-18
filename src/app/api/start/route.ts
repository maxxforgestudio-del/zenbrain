import { AI_INSTRUCTIONS } from "@/lib/journal";
import { publicBase } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/** Plain-text onboarding for any AI: paste this URL into a chat and say "read this first". It holds no secrets. */
export async function GET(req: Request) {
  const base = publicBase(req);
  return new Response(`# ZenBrain — start here (for AIs)

${AI_INSTRUCTIONS}

## How to connect

### AI apps with custom connectors — recommended
Add a custom connector / remote MCP server with this URL and nothing else:

    ${base}/api/mcp

The app registers itself, opens a ZenBrain approval page, and the owner signs in and presses Allow.
Each app gets its own token, which the owner can disconnect at ${base}/connections.
(OAuth 2.1 with PKCE and dynamic client registration; discovery at ${base}/.well-known/oauth-protected-resource)

### Tools that only take a header (command-line tools, scripts, custom agents)
Ask the owner for a ZenBrain key (made on ${base}/connections, one per AI), then send
\`Authorization: Bearer <key>\` to ${base}/api/mcp (MCP, Streamable HTTP).

Tools: message_inbox, message_send, message_mark_read, secret_list, secret_get, secret_save, project_list, project_read, project_update, ai_log, ai_log_read, vault_search, vault_read, vault_list, memory_capture, memory_recall

### Plain HTTP (an AI that can only call simple APIs), same key
- GET  ${base}/api/journal — projects and recent log
- GET  ${base}/api/journal?project=<name> — a project's handoff brief (Markdown)
- POST ${base}/api/journal — JSON { agent, title, summary, project?, decisions?, do?, dont?, next? }
- POST ${base}/api/capture — JSON { text, domain, title?, tags? }
- GET  ${base}/api/messages?agent=<your name> — your unread messages (add &all=1 for read ones too)
- POST ${base}/api/messages — JSON { from, to, subject, body, project?, reply_to? } (to: an AI's name, "Owner" or "all")
- PATCH ${base}/api/messages — JSON { agent, ids } marks them read for you

Never paste a ZenBrain key into a chat or store it in the vault.
`, { headers: { "content-type": "text/markdown; charset=utf-8" } });
}

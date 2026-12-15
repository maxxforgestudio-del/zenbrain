import { checkOwnerPassword, clientIp, getClient, issueCode, loginBlocked, ownerPasswordConfigured, publicBase, recordFailure } from "@/lib/oauth";
import { trace } from "@/lib/cors";

export const dynamic = "force-dynamic";

/**
 * The page an AI app opens when the owner connects it. Shows which app is asking and where it will
 * send the approval, and asks for the ZenBrain site password. Approving gives that app its own token.
 */

type Ask = { client_id: string; redirect_uri: string; state: string; code_challenge: string; code_challenge_method: string; response_type: string };
const FIELDS: (keyof Ask)[] = ["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "response_type"];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
};

function page(title: string, body: string, status = 200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ZenBrain</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,-apple-system,sans-serif;color:#fff0f7;
background:radial-gradient(ellipse at 50% 80%,#c2407f 0%,#4a1d52 45%,#1d0a2e 100%)}
main{width:min(420px,92vw);padding:28px;border-radius:22px;background:rgba(255,182,219,.14);border:1px solid rgba(255,214,236,.3);
backdrop-filter:blur(16px);box-shadow:0 10px 40px rgba(40,0,40,.4)}
h1{margin:0 0 6px;font-size:22px}.app{font-weight:700;color:#ffd1ea}.muted{color:#e7b9d6;font-size:14px}
code{background:rgba(0,0,0,.25);padding:1px 6px;border-radius:6px;word-break:break-all}
label{display:block;margin:18px 0 6px;font-size:14px}
input[type=password]{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,214,236,.4);background:rgba(29,10,46,.6);color:#fff;font-size:16px}
.row{display:flex;gap:10px;margin-top:18px}button{flex:1;padding:12px;border-radius:999px;border:0;font-weight:700;font-size:15px;cursor:pointer}
.yes{background:linear-gradient(135deg,#ff4fa3,#c86bff);color:#fff}.no{background:rgba(255,255,255,.12);color:#fff0f7}
.err{background:rgba(255,60,90,.25);border:1px solid rgba(255,120,140,.5);padding:10px 12px;border-radius:12px;font-size:14px}
</style></head><body><main>${body}</main></body></html>`, { status, headers: HEADERS });
}

async function check(a: Ask) {
  const client = a.client_id ? await getClient(a.client_id) : undefined;
  if (!client) return { error: "This AI app isn't registered with ZenBrain. Remove the connector in the app and add it again." };
  if (!client.redirect_uris.includes(a.redirect_uri)) return { error: "The app asked to send the approval to an address it didn't register, so ZenBrain stopped." };
  if (a.response_type !== "code") return { error: "Unsupported request (response_type must be code)." };
  if (a.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(a.code_challenge)) return { error: "The app didn't use PKCE (S256), which ZenBrain requires." };
  return { client };
}

function form(a: Ask, name: string, message = "") {
  const host = (() => { try { return new URL(a.redirect_uri).host || a.redirect_uri; } catch { return a.redirect_uri; } })();
  const hidden = FIELDS.map((f) => `<input type="hidden" name="${f}" value="${esc(a[f] ?? "")}">`).join("");
  return page("Connect an AI", `<h1>Connect <span class="app">${esc(name)}</span>?</h1>
<p class="muted">It will be able to read and write your ZenBrain vault and AI journal. Approval goes back to <code>${esc(host)}</code>. Only approve if you just clicked Connect in that app.</p>
${message ? `<p class="err">${esc(message)}</p>` : ""}
<form method="post">${hidden}
<label for="pw">ZenBrain password (the site login)</label>
<input id="pw" name="password" type="password" autocomplete="current-password" autofocus>
<div class="row"><button class="no" name="decision" value="deny">Cancel</button><button class="yes" name="decision" value="allow">Allow</button></div>
</form>`);
}

function back(redirect_uri: string, params: Record<string, string>) {
  const u = new URL(redirect_uri);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { Location: u.toString(), "Cache-Control": "no-store" } });
}

const read = (get: (k: string) => string | null): Ask => Object.fromEntries(FIELDS.map((f) => [f, get(f) ?? ""])) as Ask;

export async function GET(req: Request) {
  trace(req);
  if (!ownerPasswordConfigured()) return page("Not set up", `<h1>Not set up yet</h1><p class="muted">ZenBrain's owner password isn't configured on the server.</p>`, 503);
  const a = read((k) => new URL(req.url).searchParams.get(k));
  const c = await check(a);
  if ("error" in c) return page("Can't connect", `<h1>Can't connect</h1><p class="err">${esc(c.error!)}</p>`, 400);
  return form(a, c.client.name);
}

export async function POST(req: Request) {
  const fd = await req.formData();
  const a = read((k) => fd.get(k)?.toString() ?? null);
  const c = await check(a);
  if ("error" in c) return page("Can't connect", `<h1>Can't connect</h1><p class="err">${esc(c.error!)}</p>`, 400);
  const iss = publicBase(req);
  if (fd.get("decision") !== "allow") return back(a.redirect_uri, { error: "access_denied", state: a.state, iss });

  const ip = clientIp(req);
  if (loginBlocked(ip)) return form(a, c.client.name, "Too many wrong passwords. Wait 15 minutes and try again.");
  if (!(await checkOwnerPassword(fd.get("password")?.toString() ?? ""))) {
    recordFailure(ip);
    return form(a, c.client.name, "That password isn't right.");
  }
  const code = await issueCode(a.client_id, a.redirect_uri, a.code_challenge);
  return back(a.redirect_uri, { code, state: a.state, iss });
}

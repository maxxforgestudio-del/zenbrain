import { clientAuthOk, redeemCode, refresh } from "@/lib/oauth";
import { CORS, preflight, trace } from "@/lib/cors";

export const dynamic = "force-dynamic";

const NO_STORE = { ...CORS, "Cache-Control": "no-store", Pragma: "no-cache" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers: NO_STORE });

async function params(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return new URLSearchParams(Object.entries(j).map(([k, v]) => [k, String(v)]));
  }
  return new URLSearchParams(await req.text());
}

/** Token endpoint: authorization_code (with PKCE) and refresh_token grants. */
export async function POST(req: Request) {
  trace(req);
  const p = await params(req);
  let client_id = p.get("client_id") ?? "";
  let secret = p.get("client_secret");
  const basic = (req.headers.get("authorization") ?? "").match(/^Basic\s+(.+)$/i);
  if (basic) {
    const d = Buffer.from(basic[1], "base64").toString("utf8");
    const i = d.indexOf(":");
    client_id = decodeURIComponent(d.slice(0, i));
    secret = decodeURIComponent(d.slice(i + 1));
  }
  if (!client_id || !(await clientAuthOk(client_id, secret))) return fail("invalid_client", 401);

  const grant = p.get("grant_type");
  if (grant === "authorization_code") {
    const t = await redeemCode(p.get("code") ?? "", client_id, p.get("redirect_uri") ?? "", p.get("code_verifier") ?? "");
    return t ? Response.json(t, { headers: NO_STORE }) : fail("invalid_grant");
  }
  if (grant === "refresh_token") {
    const t = await refresh(p.get("refresh_token") ?? "", client_id);
    return t ? Response.json(t, { headers: NO_STORE }) : fail("invalid_grant");
  }
  return fail("unsupported_grant_type");
}
export const OPTIONS = preflight;

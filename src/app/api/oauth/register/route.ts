import { z } from "zod";
import { registerClient, validRedirect } from "@/lib/oauth";
import { CORS, preflight, trace } from "@/lib/cors";

export const dynamic = "force-dynamic";

const Body = z.object({
  client_name: z.string().max(200).optional(),
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
}).passthrough();

const err = (error: string, error_description: string) => (console.log(`[oauth] register refused: ${error} ${error_description}`), Response.json({ error, error_description }, { status: 400, headers: CORS }));

/** Dynamic client registration (RFC 7591). Registering grants nothing: the owner still has to approve the app. */
export async function POST(req: Request) {
  trace(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return err("invalid_client_metadata", "redirect_uris is required");
  const b = parsed.data;
  const bad = b.redirect_uris.find((u) => !validRedirect(u));
  if (bad) return err("invalid_redirect_uri", `Redirect URI not allowed: ${bad}`);
  if (b.grant_types?.some((g) => !["authorization_code", "refresh_token"].includes(g))) return err("invalid_client_metadata", "Only authorization_code and refresh_token are supported");
  const c = await registerClient(b);
  return Response.json({
    client_id: c.client_id,
    ...(c.client_secret ? { client_secret: c.client_secret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: c.name,
    redirect_uris: b.redirect_uris,
    token_endpoint_auth_method: c.auth_method,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    scope: "zenbrain",
  }, { status: 201, headers: { ...CORS, "Cache-Control": "no-store" } });
}
export const OPTIONS = preflight;

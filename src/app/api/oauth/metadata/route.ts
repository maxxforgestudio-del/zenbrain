import { publicBase } from "@/lib/oauth";
import { CORS, preflight, trace } from "@/lib/cors";

export const dynamic = "force-dynamic";

/** OAuth authorization server metadata (RFC 8414), served at /.well-known/oauth-authorization-server. */
export async function GET(req: Request) {
  trace(req);
  const base = publicBase(req);
  return Response.json({
    issuer: base,
    authorization_endpoint: `${base}/api/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: ["zenbrain"],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${base}/api/start`,
  }, { headers: CORS });
}
export const OPTIONS = preflight;

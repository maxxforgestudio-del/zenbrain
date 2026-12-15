import { publicBase } from "@/lib/oauth";
import { CORS, preflight, trace } from "@/lib/cors";

export const dynamic = "force-dynamic";

/** Protected resource metadata (RFC 9728), served at /.well-known/oauth-protected-resource[/api/mcp]. */
export async function GET(req: Request) {
  trace(req);
  const base = publicBase(req);
  return Response.json({
    resource: `${base}/api/mcp`,
    authorization_servers: [base],
    scopes_supported: ["zenbrain"],
    bearer_methods_supported: ["header"],
    resource_name: "ZenBrain",
    resource_documentation: `${base}/api/start`,
  }, { headers: CORS });
}
export const OPTIONS = preflight;

/** Open CORS for the public OAuth discovery, registration and token endpoints (browser-based MCP clients use them). */
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};
export const preflight = () => new Response(null, { status: 204, headers: CORS });

/** One line per OAuth/discovery hit in the service log (journalctl -u zenbrain), to see where an AI app's connect attempt stops. No secrets. */
export function trace(req: Request, note = "") {
  const ua = (req.headers.get("user-agent") ?? "-").slice(0, 80);
  console.log(`[oauth] ${req.method} ${new URL(req.url).pathname} ${note} ua="${ua}"`);
}

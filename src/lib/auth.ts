import "server-only";
import crypto from "node:crypto";
import { checkOwnerPassword, ownerPasswordConfigured, publicBase, verifyBearer } from "./oauth";

const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Who may use the AI endpoints (/api/mcp, /api/journal, /api/capture). Any of:
 *  - the owner's master ZENBRAIN_TOKEN (the owner's own tools),
 *  - an OAuth access token an AI app got by connecting through /api/oauth,
 *  - a named per-AI key made on /connections.
 * As `Authorization: Bearer <value>`, or `?key=<value>` for AIs that can't send headers.
 * Returns the caller's name, or null. With no ZENBRAIN_TOKEN set (local dev) everyone is "dev".
 */
export async function caller(req: Request): Promise<string | null> {
  const token = process.env.ZENBRAIN_TOKEN;
  if (!token) return "dev";
  const header = req.headers.get("authorization") ?? "";
  const value = header.match(/^Bearer\s+(.+)$/i)?.[1].trim() ?? new URL(req.url).searchParams.get("key") ?? "";
  if (!value) return null;
  if (same(value, token)) return "owner token";
  return verifyBearer(value);
}

export async function authorized(req: Request) { return (await caller(req)) !== null; }

/** 401 that tells MCP clients where to start OAuth (RFC 9728). */
export const unauthorized = (req?: Request) => {
  const headers: Record<string, string> = {};
  if (req) headers["WWW-Authenticate"] = `Bearer resource_metadata="${publicBase(req)}/.well-known/oauth-protected-resource/api/mcp"`;
  return Response.json({ error: "unauthorized", hint: "Connect with OAuth (see /api/start) or send a ZenBrain key." }, { status: 401, headers });
};

/**
 * Owner-only pages (/connections). Caddy already puts these behind the site login; this checks the
 * same Basic credentials again inside the app so a Caddy mistake can't expose them.
 */
export async function isOwner(req: Request) {
  if (!ownerPasswordConfigured()) return !process.env.ZENBRAIN_TOKEN; // local dev only
  const m = (req.headers.get("authorization") ?? "").match(/^Basic\s+(.+)$/i);
  if (!m) return false;
  const decoded = Buffer.from(m[1], "base64").toString("utf8");
  const password = decoded.slice(decoded.indexOf(":") + 1);
  return checkOwnerPassword(password);
}

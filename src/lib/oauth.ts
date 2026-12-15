import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * ZenBrain's own OAuth 2.1 authorization server, so any AI app that supports remote MCP
 * connectors can connect by URL alone:
 * the app registers itself (dynamic client registration), the owner approves it once with the site
 * password, and the app gets its own revocable token.
 *
 * Also holds per-AI keys: named bearer keys the owner makes on /connections for AIs that can't do OAuth.
 *
 * The store is one JSON file in ZENBRAIN_AUTH_DIR (outside the vault). Only SHA-256 hashes of
 * codes, tokens and keys are stored.
 */

const AUTH_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.ZENBRAIN_AUTH_DIR ?? path.join(process.cwd(), ".zenbrain-auth"));
const STORE = () => path.join(/*turbopackIgnore: true*/ AUTH_DIR, "oauth.json");

export const ACCESS_TTL = 24 * 3600; // seconds
const REFRESH_TTL = 180 * 24 * 3600;
const CODE_TTL = 5 * 60;
const MAX_PENDING_CLIENTS = 50; // registered but never approved

type Client = { name: string; redirect_uris: string[]; secret_hash?: string; created: string; approved?: boolean };
type Code = { client_id: string; redirect_uri: string; challenge: string; expires: number };
type Token = { grant_id: string; type: "access" | "refresh"; expires: number };
type Grant = { client_id: string; name: string; redirect_host: string; created: string; last_used?: string };
type Key = { id: string; name: string; created: string; last_used?: string };
type Store = { clients: Record<string, Client>; codes: Record<string, Code>; tokens: Record<string, Token>; grants: Record<string, Grant>; keys: Record<string, Key> };

const empty = (): Store => ({ clients: {}, codes: {}, tokens: {}, grants: {}, keys: {} });
const now = () => Math.floor(Date.now() / 1000);
export const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const random = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

let cache: Store | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function load(): Promise<Store> {
  if (cache) return cache;
  try { cache = { ...empty(), ...JSON.parse(await fs.readFile(STORE(), "utf8")) } as Store; }
  catch { cache = empty(); }
  return cache;
}
async function save(s: Store) {
  const t = now();
  for (const [k, v] of Object.entries(s.codes)) if (v.expires < t) delete s.codes[k];
  for (const [k, v] of Object.entries(s.tokens)) if (v.expires < t) delete s.tokens[k];
  await fs.mkdir(AUTH_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${STORE()}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(s, null, 1), { mode: 0o600 });
  await fs.rename(tmp, STORE());
}
/** Serialise every change so concurrent requests can't lose writes. */
function change<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => { const s = await load(); const out = await fn(s); await save(s); return out; });
  queue = run.catch(() => {});
  return run;
}

/* ───────── public URL ───────── */

export function publicBase(req: Request) {
  if (process.env.ZENBRAIN_PUBLIC_URL) return process.env.ZENBRAIN_PUBLIC_URL.replace(/\/$/, "");
  const u = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? u.host;
  return `${proto}://${host}`;
}

/* ───────── owner password (same as the site login) ───────── */

/** ZENBRAIN_OWNER_PASSWORD_HASH = "scrypt$<saltB64url>$<hashB64url>" (N=16384, r=8, p=1, 32 bytes). */
export function ownerPasswordConfigured() { return !!process.env.ZENBRAIN_OWNER_PASSWORD_HASH; }
export async function checkOwnerPassword(password: string) {
  const conf = process.env.ZENBRAIN_OWNER_PASSWORD_HASH;
  if (!conf || !password) return false;
  const [scheme, salt, hash] = conf.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const got = await new Promise<Buffer>((res, rej) =>
    crypto.scrypt(password, Buffer.from(salt, "base64url"), expected.length, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

/** Simple brute-force brake: 5 wrong passwords per IP per 15 min, 20 overall per hour. */
const fails = new Map<string, number[]>();
export function loginBlocked(ip: string) {
  const t = Date.now();
  const mine = (fails.get(ip) ?? []).filter((x) => t - x < 15 * 60_000);
  const all = [...fails.values()].flat().filter((x) => t - x < 3600_000);
  return mine.length >= 5 || all.length >= 20;
}
export function recordFailure(ip: string) {
  const list = (fails.get(ip) ?? []).filter((x) => Date.now() - x < 3600_000);
  list.push(Date.now());
  fails.set(ip, list);
}
export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";

/* ───────── dynamic client registration ───────── */

const BAD_SCHEMES = new Set(["javascript", "data", "file", "vbscript", "blob", "about"]);
export function validRedirect(uri: string) {
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash) return false;
  const scheme = u.protocol.slice(0, -1).toLowerCase();
  if (scheme === "https") return true;
  if (scheme === "http") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  return /^[a-z][a-z0-9+.-]*$/.test(scheme) && !BAD_SCHEMES.has(scheme); // desktop app schemes, e.g. cursor://
}

export async function registerClient(input: { client_name?: string; redirect_uris: string[]; token_endpoint_auth_method?: string }) {
  const client_id = `zb_${random(18)}`;
  const confidential = input.token_endpoint_auth_method === "client_secret_post" || input.token_endpoint_auth_method === "client_secret_basic";
  const client_secret = confidential ? random(32) : undefined;
  const name = (input.client_name ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 80) || "Unnamed AI app";
  await change((s) => {
    const pending = Object.entries(s.clients).filter(([, c]) => !c.approved).sort((a, b) => a[1].created.localeCompare(b[1].created));
    while (pending.length >= MAX_PENDING_CLIENTS) delete s.clients[pending.shift()![0]];
    s.clients[client_id] = { name, redirect_uris: input.redirect_uris, secret_hash: client_secret ? sha(client_secret) : undefined, created: new Date().toISOString() };
  });
  return { client_id, client_secret, name, auth_method: confidential ? input.token_endpoint_auth_method! : "none" };
}

export async function getClient(id: string) { return (await load()).clients[id]; }

export async function clientAuthOk(client_id: string, secret: string | null) {
  const c = await getClient(client_id);
  if (!c) return false;
  if (!c.secret_hash) return true; // public client: PKCE protects the code
  return !!secret && crypto.timingSafeEqual(Buffer.from(sha(secret)), Buffer.from(c.secret_hash));
}

/* ───────── authorization codes and tokens ───────── */

export async function issueCode(client_id: string, redirect_uri: string, challenge: string) {
  const code = random(32);
  await change((s) => {
    const c = s.clients[client_id];
    if (!c) throw new Error("unknown client");
    c.approved = true;
    s.codes[sha(code)] = { client_id, redirect_uri, challenge, expires: now() + CODE_TTL };
  });
  return code;
}

function mint(s: Store, grant_id: string) {
  const access = `zba_${random(32)}`, refresh = `zbr_${random(32)}`;
  s.tokens[sha(access)] = { grant_id, type: "access", expires: now() + ACCESS_TTL };
  s.tokens[sha(refresh)] = { grant_id, type: "refresh", expires: now() + REFRESH_TTL };
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL, refresh_token: refresh, scope: "zenbrain" };
}

const s256 = (v: string) => crypto.createHash("sha256").update(v).digest("base64url");

export async function redeemCode(code: string, client_id: string, redirect_uri: string, verifier: string) {
  return change((s) => {
    const key = sha(code);
    const c = s.codes[key];
    delete s.codes[key]; // single use
    if (!c || c.expires < now() || c.client_id !== client_id || c.redirect_uri !== redirect_uri) return null;
    if (!verifier || s256(verifier) !== c.challenge) return null;
    const client = s.clients[client_id];
    if (!client) return null;
    // One connection per app: reconnecting the same app reuses its entry on /connections.
    let grant_id = Object.entries(s.grants).find(([, g]) => g.client_id === client_id)?.[0];
    if (!grant_id) {
      grant_id = random(12);
      s.grants[grant_id] = { client_id, name: client.name, redirect_host: new URL(redirect_uri).host || redirect_uri, created: new Date().toISOString() };
    }
    return mint(s, grant_id);
  });
}

export async function refresh(refresh_token: string, client_id: string) {
  return change((s) => {
    const key = sha(refresh_token);
    const t = s.tokens[key];
    if (!t || t.type !== "refresh" || t.expires < now()) return null;
    const g = s.grants[t.grant_id];
    if (!g || g.client_id !== client_id) return null;
    delete s.tokens[key]; // rotate
    return mint(s, t.grant_id);
  });
}

/** Returns the connection name if this bearer value is a live OAuth access token or per-AI key. */
export async function verifyBearer(value: string): Promise<string | null> {
  const s = await load();
  const h = sha(value);
  const t = s.tokens[h];
  if (t && t.type === "access" && t.expires >= now()) {
    const g = s.grants[t.grant_id];
    if (!g) return null;
    touch(g);
    return g.name;
  }
  const k = s.keys[h];
  if (k) { touch(k); return k.name; }
  return null;
}

/** Record last use at most every 10 minutes, so tool calls don't rewrite the store each time. */
function touch(rec: { last_used?: string }) {
  const t = new Date();
  if (rec.last_used && t.getTime() - Date.parse(rec.last_used) < 600_000) return;
  rec.last_used = t.toISOString();
  void change(() => {});
}

/* ───────── owner's connections page ───────── */

export async function listConnections() {
  const s = await load();
  return {
    oauth: Object.entries(s.grants).map(([id, g]) => ({ id, name: g.name, via: g.redirect_host, created: g.created, last_used: g.last_used ?? null })),
    keys: Object.values(s.keys).map((k) => ({ id: k.id, name: k.name, created: k.created, last_used: k.last_used ?? null })),
  };
}

export async function createKey(name: string) {
  const key = `zbk_${random(32)}`;
  const id = random(9);
  await change((s) => { s.keys[sha(key)] = { id, name: name.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 60) || "AI", created: new Date().toISOString() }; });
  return { id, key };
}

export async function revoke(id: string) {
  return change((s) => {
    let hit = false;
    const g = s.grants[id];
    if (g) {
      // Fully disconnect: tokens, pending codes and the app's registration all go; it must be added again.
      delete s.grants[id];
      delete s.clients[g.client_id];
      for (const [k, t] of Object.entries(s.tokens)) if (t.grant_id === id) delete s.tokens[k];
      for (const [k, c] of Object.entries(s.codes)) if (c.client_id === g.client_id) delete s.codes[k];
      hit = true;
    }
    for (const [k, v] of Object.entries(s.keys)) if (v.id === id) { delete s.keys[k]; hit = true; }
    return hit;
  });
}

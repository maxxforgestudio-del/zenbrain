import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { encryptionOn, open, seal } from "./sealed";

/**
 * Secrets: passwords, keys and passcodes the AIs can use, but only with the owner's approval.
 *
 * - Stored as ONE sealed file (AES-256-GCM, the vault key) in ZENBRAIN_AUTH_DIR, outside the vault,
 *   so secrets never show up in notes, search, the 3D view or vault backups.
 * - Reading or changing a secret needs the current access code. Only the owner sees it, on the
 *   Secrets page behind the site login; AI tokens cannot read it.
 * - Each code works once. The moment it's used, a new code replaces it.
 * - 5 wrong codes lock secret access for 15 minutes and replace the code.
 * - AIs can add NEW secrets without a code, but can't overwrite or read existing ones without one.
 */

const AUTH_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.ZENBRAIN_AUTH_DIR ?? path.join(process.cwd(), ".zenbrain-auth"));
const FILE = () => path.join(/*turbopackIgnore: true*/ AUTH_DIR, "secrets.sealed");
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const CODE_LEN = 10;
const MAX_WRONG = 5;
const LOCK_MS = 15 * 60_000;

type Secret = { value: string; description: string; added_by: string; created: string; updated: string };
type LogEntry = { at: string; agent: string; via: string; action: "read" | "saved" | "replaced" | "wrong code" | "locked" | "deleted" | "new code"; names: string[] };
type Store = { code: string; code_since: string; wrong: number[]; locked_until: number; secrets: Record<string, Secret>; log: LogEntry[] };

function newCode() {
  let s = "";
  while (s.length < CODE_LEN) {
    const b = crypto.randomBytes(1)[0];
    if (b < 256 - (256 % ALPHABET.length)) s += ALPHABET[b % ALPHABET.length]; // no modulo bias
  }
  return s;
}
const nowIso = () => new Date().toISOString();
const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
const cleanName = (n: string) => n.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
const sameCode = (a: string, b: string) => {
  const x = crypto.createHash("sha256").update(a).digest(), y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y) && a.length === b.length;
};
export const formatCode = (c: string) => `${c.slice(0, 5)}-${c.slice(5)}`;

function need() {
  if (!encryptionOn()) throw new Error("Secrets need encryption turned on (set ZENBRAIN_VAULT_KEY or ZENBRAIN_VAULT_KEY_FILE).");
}

async function load(): Promise<Store> {
  need();
  try {
    return JSON.parse(open(await fs.readFile(FILE(), "utf8"))) as Store;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("The secrets file couldn't be opened. Nothing was changed.");
    return { code: newCode(), code_since: nowIso(), wrong: [], locked_until: 0, secrets: {}, log: [] };
  }
}
async function save(s: Store) {
  await fs.mkdir(AUTH_DIR, { recursive: true, mode: 0o700 });
  s.log = s.log.slice(-300);
  const tmp = `${FILE()}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, seal(JSON.stringify(s)), { mode: 0o600 });
  await fs.rename(tmp, FILE());
}

/** One change at a time, so two AIs can never both use the same code. */
let queue: Promise<unknown> = Promise.resolve();
function change<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => { const s = await load(); const r = await fn(s); await save(s); return r; });
  queue = run.catch(() => {});
  return run;
}

function rotate(s: Store) { s.code = newCode(); s.code_since = nowIso(); }

/** Check and use up the code. Throws a plain-language error if it's wrong or access is locked. */
function useCode(s: Store, code: string | undefined, agent: string, via: string, names: string[]) {
  const t = Date.now();
  if (s.locked_until > t) throw new Error(`Secret access is locked after too many wrong codes. Try again after ${new Date(s.locked_until).toISOString().slice(11, 16)} UTC.`);
  if (!code) throw new Error("This needs the owner's current access code. Ask the owner for it; each code works once.");
  if (!sameCode(normCode(code), s.code)) {
    s.wrong = [...s.wrong.filter((x) => t - x < LOCK_MS), t];
    s.log.push({ at: nowIso(), agent, via, action: "wrong code", names });
    if (s.wrong.length >= MAX_WRONG) {
      s.locked_until = t + LOCK_MS; s.wrong = []; rotate(s);
      s.log.push({ at: nowIso(), agent, via, action: "locked", names: [] });
    }
    return false;
  }
  s.wrong = []; rotate(s); // one use: replace it right away
  return true;
}

const findName = (s: Store, name: string) => Object.keys(s.secrets).find((k) => k.toLowerCase() === cleanName(name).toLowerCase());

/* ───────── for AIs ───────── */

/** Names and descriptions only, never values. No code needed. */
export async function listSecrets() {
  const s = await change((s) => s); // creates the store (and the first code) if needed
  return Object.entries(s.secrets).sort(([a], [b]) => a.localeCompare(b))
    .map(([name, x]) => ({ name, description: x.description, added_by: x.added_by, updated: x.updated.slice(0, 10) }));
}

/** Read secrets with the owner's one-time code. The code is used up even if some names don't exist. */
export async function getSecrets(input: { names: string[]; code: string; agent: string }, via: string) {
  const agent = cleanName(input.agent) || "Unknown AI";
  const asked = [...new Set(input.names.map(cleanName).filter(Boolean))].slice(0, 20);
  if (!asked.length) throw new Error("Say which secret you need (see secret_list).");
  return change((s) => {
    if (!useCode(s, input.code, agent, via, asked)) return { ok: false as const, error: "That code isn't right. Ask the owner for the current code. After 5 wrong codes, secret access locks for 15 minutes." };
    const found: Record<string, string> = {}, missing: string[] = [];
    for (const n of asked) { const k = findName(s, n); if (k) found[k] = s.secrets[k].value; else missing.push(n); }
    s.log.push({ at: nowIso(), agent, via, action: "read", names: Object.keys(found) });
    return { ok: true as const, secrets: found, missing, note: "The code is now used up. Don't write these values into notes, messages or logs." };
  });
}

/** Save a secret. New names need no code; replacing an existing one needs the owner's code. */
export async function saveSecret(input: { name: string; value: string; description?: string; agent: string; code?: string }, via: string) {
  const agent = cleanName(input.agent) || "Unknown AI";
  const name = cleanName(input.name);
  if (!name) throw new Error("A secret needs a name.");
  if (!input.value) throw new Error("A secret needs a value.");
  if (input.value.length > 20_000) throw new Error("That value is too long (20,000 characters at most).");
  return change((s) => {
    const existing = findName(s, name);
    if (existing) {
      if (!input.code) return { ok: false as const, error: `"${existing}" already exists. Replacing it needs the owner's current access code.` };
      if (!useCode(s, input.code, agent, via, [existing])) return { ok: false as const, error: input.code ? "That code isn't right." : `"${existing}" already exists. Replacing it needs the owner's current access code.` };
    }
    const key = existing ?? name, t = nowIso();
    s.secrets[key] = { value: input.value, description: cleanName(input.description ?? s.secrets[key]?.description ?? "").slice(0, 200), added_by: agent, created: s.secrets[key]?.created ?? t, updated: t };
    s.log.push({ at: t, agent, via, action: existing ? "replaced" : "saved", names: [key] });
    return { ok: true as const, name: key, replaced: !!existing };
  });
}

/* ───────── for the owner (site login only) ───────── */

export async function ownerView() {
  const s = await change((s) => s);
  return {
    code: formatCode(s.code), code_since: s.code_since,
    locked_until: s.locked_until > Date.now() ? new Date(s.locked_until).toISOString() : null,
    secrets: Object.entries(s.secrets).sort(([a], [b]) => a.localeCompare(b)).map(([name, x]) => ({ name, description: x.description, added_by: x.added_by, updated: x.updated })),
    log: s.log.slice(-40).reverse(),
  };
}
export const ownerReveal = (name: string) => change((s) => { const k = findName(s, name); if (!k) throw new Error("No such secret"); return { name: k, value: s.secrets[k].value }; });
export const ownerNewCode = () => change((s) => { rotate(s); s.locked_until = 0; s.wrong = []; s.log.push({ at: nowIso(), agent: "Owner", via: "dashboard", action: "new code", names: [] }); return { code: formatCode(s.code) }; });
export const ownerDelete = (name: string) => change((s) => { const k = findName(s, name); if (!k) throw new Error("No such secret"); delete s.secrets[k]; s.log.push({ at: nowIso(), agent: "Owner", via: "dashboard", action: "deleted", names: [k] }); return { deleted: k }; });
export const ownerSave = (input: { name: string; value: string; description?: string }) => change((s) => {
  const name = cleanName(input.name);
  if (!name || !input.value) throw new Error("Name and value are required");
  const k = findName(s, name) ?? name, t = nowIso();
  const replaced = !!s.secrets[k];
  s.secrets[k] = { value: input.value.slice(0, 20_000), description: cleanName(input.description ?? "").slice(0, 200), added_by: "Owner", created: s.secrets[k]?.created ?? t, updated: t };
  s.log.push({ at: t, agent: "Owner", via: "dashboard", action: replaced ? "replaced" : "saved", names: [k] });
  return { name: k, replaced };
});

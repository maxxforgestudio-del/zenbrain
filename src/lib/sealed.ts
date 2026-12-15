import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";

/**
 * Encryption at rest for vault notes (AES-256-GCM).
 *
 * Turn it on by giving ZenBrain a 32-byte key, either:
 *   ZENBRAIN_VAULT_KEY=<base64url key>          or
 *   ZENBRAIN_VAULT_KEY_FILE=/path/to/keyfile    (file holds the base64url key)
 * Make one with: node scripts/vault-crypt.mjs keygen
 *
 * With a key, every note ZenBrain writes is sealed on disk as one line:
 *   ZBENC1:<base64url(iv 12 bytes | tag 16 bytes | ciphertext)>
 * Notes still in plain Markdown are read as-is, so a vault can be switched over gradually
 * (or all at once with `node scripts/vault-crypt.mjs encrypt <vault>`).
 * Lose the key and the sealed notes can't be read: keep a copy somewhere safe.
 * File names (note titles) are not encrypted.
 */

const PREFIX = "ZBENC1:";

function loadKey(): Buffer | null {
  let raw = process.env.ZENBRAIN_VAULT_KEY?.trim();
  if (!raw && process.env.ZENBRAIN_VAULT_KEY_FILE) raw = readFileSync(process.env.ZENBRAIN_VAULT_KEY_FILE, "utf8").trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64url");
  if (key.length !== 32) throw new Error("ZENBRAIN_VAULT_KEY must be 32 bytes, base64url-encoded (make one with scripts/vault-crypt.mjs keygen)");
  return key;
}
const KEY = loadKey();

export const encryptionOn = () => KEY !== null;

export function seal(text: string): string {
  if (!KEY) return text;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url") + "\n";
}

export function open(stored: string): string {
  if (!stored.startsWith(PREFIX)) return stored;
  if (!KEY) throw new Error("This note is encrypted and ZenBrain has no vault key (set ZENBRAIN_VAULT_KEY)");
  const raw = Buffer.from(stored.slice(PREFIX.length).trim(), "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", KEY, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}

/** Read a vault note as plain Markdown, decrypting if needed. */
export const readNote = async (file: string) => open(await fs.readFile(file, "utf8"));

/** Write a vault note, encrypting when a vault key is set. Atomic unless creating with flag "wx". */
export async function writeNote(file: string, text: string, opts?: { flag?: "wx" }) {
  if (opts?.flag === "wx") return fs.writeFile(file, seal(text), { flag: "wx" });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, seal(text));
  await fs.rename(tmp, file);
}

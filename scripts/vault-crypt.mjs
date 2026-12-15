#!/usr/bin/env node
// ZenBrain vault encryption tool (AES-256-GCM, same format as src/lib/sealed.ts).
//
//   node scripts/vault-crypt.mjs keygen                 print a new random key
//   node scripts/vault-crypt.mjs encrypt <vault-dir>    seal every plain .md note in place
//   node scripts/vault-crypt.mjs decrypt <vault-dir>    turn sealed notes back into plain Markdown
//   node scripts/vault-crypt.mjs check   <vault-dir>    count sealed and plain notes
//
// encrypt/decrypt read the key from ZENBRAIN_VAULT_KEY or ZENBRAIN_VAULT_KEY_FILE.
// Back up the vault before running encrypt or decrypt.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";

const PREFIX = "ZBENC1:";
const [cmd, dir] = process.argv.slice(2);

function key() {
  let raw = process.env.ZENBRAIN_VAULT_KEY?.trim();
  if (!raw && process.env.ZENBRAIN_VAULT_KEY_FILE) raw = readFileSync(process.env.ZENBRAIN_VAULT_KEY_FILE, "utf8").trim();
  if (!raw) throw new Error("Set ZENBRAIN_VAULT_KEY or ZENBRAIN_VAULT_KEY_FILE");
  const k = Buffer.from(raw, "base64url");
  if (k.length !== 32) throw new Error("Key must be 32 bytes, base64url");
  return k;
}
async function* walk(d) {
  for (const e of await fs.readdir(d, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith(".md")) yield p;
  }
}
const seal = (k, text) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url") + "\n";
};
const open = (k, stored) => {
  const raw = Buffer.from(stored.slice(PREFIX.length).trim(), "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
};
async function replace(file, text) {
  const tmp = `${file}.tmp-crypt`;
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, file);
}

if (cmd === "keygen") {
  console.log(crypto.randomBytes(32).toString("base64url"));
} else if (["encrypt", "decrypt", "check"].includes(cmd) && dir) {
  const k = cmd === "check" ? null : key();
  let sealed = 0, plain = 0, changed = 0;
  for await (const f of walk(path.resolve(dir))) {
    const s = await fs.readFile(f, "utf8");
    const isSealed = s.startsWith(PREFIX);
    isSealed ? sealed++ : plain++;
    if (cmd === "encrypt" && !isSealed) {
      await replace(f, seal(k, s));
      if (open(k, await fs.readFile(f, "utf8")) !== s) throw new Error(`Verify failed: ${f}`);
      changed++;
    }
    if (cmd === "decrypt" && isSealed) { await replace(f, open(k, s)); changed++; }
  }
  console.log(`${cmd}: ${sealed} sealed, ${plain} plain before; ${changed} changed`);
} else {
  console.log("usage: vault-crypt.mjs keygen | encrypt <dir> | decrypt <dir> | check <dir>");
  process.exit(1);
}

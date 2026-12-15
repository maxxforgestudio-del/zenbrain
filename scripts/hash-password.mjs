#!/usr/bin/env node
// Hash the site password for ZENBRAIN_OWNER_PASSWORD_HASH. Reads the password from stdin:
//   printf '%s' 'your-site-password' | node scripts/hash-password.mjs
import crypto from "node:crypto";
let pw = "";
process.stdin.on("data", (d) => (pw += d)).on("end", () => {
  pw = pw.replace(/\r?\n$/, "");
  if (!pw) { console.error("No password on stdin"); process.exit(1); }
  const salt = crypto.randomBytes(16);
  crypto.scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => {
    if (e) throw e;
    console.log(`scrypt$${salt.toString("base64url")}$${k.toString("base64url")}`);
  });
});

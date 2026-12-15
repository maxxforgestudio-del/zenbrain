import fs from "node:fs/promises";
import { loadVault, VAULT_DIR } from "@/lib/vault";
import { hindsightHealth } from "@/lib/hindsight";
import { encryptionOn } from "@/lib/sealed";
export const dynamic = "force-dynamic";
export async function GET() {
  const [notes, hindsight, vaultOk] = await Promise.all([
    loadVault(),
    hindsightHealth(),
    fs.access(VAULT_DIR).then(() => true, () => false),
  ]);
  return Response.json({
    vault: { ok: vaultOk, notes: notes.length, encrypted: encryptionOn() },
    hindsight,
    mcp: "ready",
    authRequired: !!process.env.ZENBRAIN_TOKEN,
  });
}

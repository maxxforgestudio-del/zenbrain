import "server-only";

/**
 * Thin bridge to a Hindsight memory server (https://github.com/vectorize-io/hindsight).
 * Configure HINDSIGHT_URL (e.g. http://127.0.0.1:8888), HINDSIGHT_BANK and optionally HINDSIGHT_API_KEY.
 * Every call fails soft: the vault stays the source of truth when Hindsight is offline.
 */
const URL_ = process.env.HINDSIGHT_URL?.replace(/\/$/, "");
const BANK = encodeURIComponent(process.env.HINDSIGHT_BANK ?? "zenbrain");
const headers = () => ({
  "content-type": "application/json",
  ...(process.env.HINDSIGHT_API_KEY ? { authorization: `Bearer ${process.env.HINDSIGHT_API_KEY}` } : {}),
});

export type HindsightStatus = "online" | "offline" | "unconfigured";

async function call(path: string, init?: RequestInit) {
  if (!URL_) throw new Error("HINDSIGHT_URL not set");
  const res = await fetch(`${URL_}${path}`, { ...init, headers: headers(), signal: AbortSignal.timeout(4000), cache: "no-store" });
  if (!res.ok) throw new Error(`Hindsight ${res.status}`);
  return res.headers.get("content-type")?.includes("json") ? res.json() : res.text();
}

export async function hindsightHealth(): Promise<HindsightStatus> {
  if (!URL_) return "unconfigured";
  try { await call("/health"); return "online"; } catch { return "offline"; }
}

export async function retain(content: string, context: Record<string, unknown>) {
  if (!URL_) return { synced: false, reason: "unconfigured" as const };
  try {
    await call(`/v1/default/banks/${BANK}/memories`, {
      method: "POST",
      body: JSON.stringify({ items: [{ content, context: JSON.stringify(context) }] }),
    });
    return { synced: true as const };
  } catch (e) {
    return { synced: false, reason: (e as Error).message };
  }
}

export async function recall(query: string) {
  if (!URL_) return { ok: false, reason: "unconfigured", results: [] as unknown[] };
  try {
    const data = await call(`/v1/default/banks/${BANK}/memories/recall`, { method: "POST", body: JSON.stringify({ query }) });
    return { ok: true, results: (data?.results ?? data) as unknown[] };
  } catch (e) {
    return { ok: false, reason: (e as Error).message, results: [] as unknown[] };
  }
}

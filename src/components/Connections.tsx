"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Conn = { id: string; name: string; via?: string; created: string; last_used: string | null };
type Data = { oauth: Conn[]; keys: Conn[] };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never");

/** Owner page: which AIs can reach ZenBrain, plus keys for AIs that can't sign in with OAuth. */
export default function Connections() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);
  const base = typeof window === "undefined" ? "" : window.location.origin;

  const load = useCallback(() => fetch("/api/connections", { cache: "no-store" })
    .then(async (r) => (r.ok ? setData(await r.json()) : setError("Couldn't load connections. Reload the page and sign in."))), []);
  useEffect(() => { load(); }, [load]);

  async function remove(c: Conn) {
    if (!confirm(`Disconnect ${c.name}? It will lose access to ZenBrain right away.`)) return;
    await fetch(`/api/connections?id=${encodeURIComponent(c.id)}`, { method: "DELETE" });
    void load();
  }
  async function makeKey(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch("/api/connections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    if (!r.ok) return setError("Couldn't make a key.");
    const { key } = await r.json();
    setFresh({ name, key });
    setName("");
    void load();
  }

  const row = (c: Conn) => (
    <li key={c.id} className="flex items-center justify-between gap-3 rounded-2xl bg-black/20 px-4 py-3">
      <div className="min-w-0">
        <div className="font-semibold text-[#ffd1ea]">{c.name}</div>
        <div className="text-xs text-[#e7b9d6]">{c.via ? `via ${c.via} · ` : ""}added {when(c.created)} · last used {when(c.last_used)}</div>
      </div>
      <button onClick={() => remove(c)} className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20">Disconnect</button>
    </li>
  );

  return (
    <main className="min-h-full overflow-y-auto bg-[radial-gradient(ellipse_at_50%_90%,#c2407f_0%,#4a1d52_45%,#1d0a2e_100%)] px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="flex items-baseline justify-between">
          <h1 className="font-[family-name:var(--font-script)] text-3xl text-white">Connected AIs</h1>
          <Link href="/" className="text-sm text-[#ffc2e2] underline">Back to ZenBrain</Link>
        </header>
        {error && <p className="rounded-xl bg-red-500/25 px-4 py-2 text-sm">{error}</p>}

        <section className="hud-glass space-y-3 rounded-3xl p-5">
          <h2 className="font-bold">Add an AI app (recommended)</h2>
          <p className="text-sm text-[#e7b9d6]">In the AI app, add a custom connector (MCP server) with this URL. The app opens a ZenBrain page; enter your site password and press Allow.</p>
          <code className="block rounded-xl bg-black/30 px-3 py-2 text-sm break-all">{base}/api/mcp</code>
          <ul className="space-y-2">{data?.oauth.length ? data.oauth.map(row) : <li className="text-sm text-[#e7b9d6]">None yet.</li>}</ul>
        </section>

        <section className="hud-glass space-y-3 rounded-3xl p-5">
          <h2 className="font-bold">Keys for AIs that can&apos;t sign in</h2>
          <p className="text-sm text-[#e7b9d6]">For tools that only take a header or URL (Gemini CLI, scripts, custom agents). Each AI gets its own key so you can cut one off without touching the others. Send it as <code>Authorization: Bearer &lt;key&gt;</code>.</p>
          <form onSubmit={makeKey} className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Gemini CLI" maxLength={60}
              className="min-w-0 flex-1 rounded-xl border border-white/30 bg-black/30 px-3 py-2 text-white placeholder:text-white/50" />
            <button disabled={!name.trim()} className="rounded-full bg-gradient-to-br from-[#ff4fa3] to-[#c86bff] px-4 font-bold disabled:opacity-50">Make key</button>
          </form>
          {fresh && (
            <div className="space-y-2 rounded-xl border border-[#ffd1ea]/50 bg-black/30 p-3 text-sm">
              <p>Key for <b>{fresh.name}</b>. Copy it now; it won&apos;t be shown again.</p>
              <code className="block break-all">{fresh.key}</code>
              <button onClick={() => { void navigator.clipboard.writeText(fresh.key); }} className="rounded-full bg-white/15 px-3 py-1">Copy</button>
            </div>
          )}
          <ul className="space-y-2">{data?.keys.length ? data.keys.map(row) : <li className="text-sm text-[#e7b9d6]">None yet.</li>}</ul>
        </section>
      </div>
    </main>
  );
}

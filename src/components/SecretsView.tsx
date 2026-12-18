"use client";

import { useCallback, useEffect, useState } from "react";

type View = {
  code: string; code_since: string; locked_until: string | null;
  secrets: { name: string; description: string; added_by: string; updated: string }[];
  log: { at: string; agent: string; via: string; action: string; names: string[] }[];
};
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const post = (body: object) => fetch("/api/safe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Secrets: the owner's one-time access code, stored secrets and who used them. Owner only. */
export default function SecretsView() {
  const [v, setV] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [shown, setShown] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<null | { name: string; value: string; description: string }>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/safe", { cache: "no-store" }).catch(() => null);
    if (!r) return setError("Couldn't reach ZenBrain.");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error === "owner only" ? "Only the owner can open Secrets. Sign in with the site password." : d.error ?? "Couldn't load secrets.");
    setError(""); setV(d);
  }, []);
  // Refresh often, so a code an AI just used is replaced on screen right away.
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  // Hide revealed values again after 30 seconds.
  useEffect(() => { if (!Object.keys(shown).length) return; const t = setTimeout(() => setShown({}), 30_000); return () => clearTimeout(t); }, [shown]);

  async function act(body: object, after?: (d: Record<string, string>) => void) {
    const r = await post(body);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error ?? "That didn't work.");
    after?.(d); await load();
  }
  async function copy() {
    if (!v) return;
    await navigator.clipboard.writeText(v.code).catch(() => {});
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="h-full overflow-y-auto px-4 pt-32 pb-28 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-4">
        <h3 className="font-script text-2xl text-paper">Secrets</h3>
        {error && <p className="rounded-xl bg-red-500/25 px-4 py-2 text-sm">{error}</p>}

        {v && (
          <section className="hud-glass space-y-3 rounded-2xl p-5" aria-labelledby="code-h">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 id="code-h" className="text-sm text-mist">Access code for AIs</h4>
              <span className="text-[11px] text-mist">Made {when(v.code_since)} · works once, then changes</span>
            </div>
            {v.locked_until ? (
              <p className="text-sm text-amber-300">Locked after too many wrong codes until {when(v.locked_until)}. Press New code to unlock now.</p>
            ) : (
              <div className="font-mono text-3xl tracking-[0.2em] text-paper sm:text-4xl" aria-live="polite">{v.code}</div>
            )}
            <div className="flex flex-wrap gap-2">
              <button onClick={copy} className="rounded-full bg-rose/80 px-4 py-1.5 text-sm font-bold">{copied ? "Copied" : "Copy"}</button>
              <button onClick={() => act({ action: "new_code" })} className="rounded-full border border-white/20 px-4 py-1.5 text-sm text-paper hover:bg-white/5">New code</button>
            </div>
            <p className="text-xs text-mist">Give this code to an AI only when you want it to read or replace a secret. It works for one request. Press New code to cancel a code you shared.</p>
          </section>
        )}

        {v && (
          <section className="space-y-2" aria-labelledby="list-h">
            <div className="flex items-center justify-between">
              <h4 id="list-h" className="text-sm text-mist">{v.secrets.length} secret{v.secrets.length === 1 ? "" : "s"}</h4>
              <button onClick={() => setAdding(adding ? null : { name: "", value: "", description: "" })}
                className="rounded-full bg-gradient-to-br from-[#ff4fa3] to-[#c86bff] px-4 py-1.5 text-sm font-bold">{adding ? "Cancel" : "+ Add secret"}</button>
            </div>
            {adding && (
              <form onSubmit={(e) => { e.preventDefault(); act({ action: "save", ...adding }, () => setAdding(null)); }} className="hud-glass space-y-2 rounded-2xl p-4" autoComplete="off">
                <input value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} placeholder="Name, e.g. Stripe test key" maxLength={80} autoFocus
                  className="w-full rounded-xl border border-white/20 bg-black/30 px-3 py-2 text-paper outline-none placeholder:text-mist" />
                <input type="password" value={adding.value} onChange={(e) => setAdding({ ...adding, value: e.target.value })} placeholder="Secret value" autoComplete="new-password"
                  className="w-full rounded-xl border border-white/20 bg-black/30 px-3 py-2 font-mono text-paper outline-none placeholder:text-mist" />
                <input value={adding.description} onChange={(e) => setAdding({ ...adding, description: e.target.value })} placeholder="What it's for (optional)" maxLength={200}
                  className="w-full rounded-xl border border-white/20 bg-black/30 px-3 py-2 text-sm text-paper outline-none placeholder:text-mist" />
                <p className="text-xs text-mist">Saving with a name that already exists replaces that secret.</p>
                <button disabled={!adding.name.trim() || !adding.value} className="rounded-full bg-rose/80 px-4 py-1.5 text-sm font-bold disabled:opacity-50">Save</button>
              </form>
            )}
            {v.secrets.length === 0 && !adding && <p className="hud-glass rounded-2xl p-4 text-sm text-mist">No secrets yet. Add one here, or an AI can save one with <code className="text-paper">secret_save</code>.</p>}
            <ul className="space-y-2">
              {v.secrets.map((s) => (
                <li key={s.name} className="hud-glass rounded-2xl p-4">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-bold text-paper">{s.name}</span>
                    <span className="text-[11px] text-mist">added by {s.added_by} · updated {when(s.updated)}</span>
                  </div>
                  {s.description && <p className="mt-1 text-xs text-mist">{s.description}</p>}
                  {shown[s.name] !== undefined && <p className="mt-2 break-all rounded-lg bg-black/40 px-3 py-2 font-mono text-sm text-paper">{shown[s.name]}</p>}
                  <div className="mt-2 flex gap-2 text-xs">
                    {shown[s.name] === undefined
                      ? <button onClick={() => act({ action: "reveal", name: s.name }, (d) => setShown((x) => ({ ...x, [d.name]: d.value })))} className="rounded-full border border-white/20 px-3 py-1 text-paper hover:bg-white/5">Show</button>
                      : <button onClick={() => setShown((x) => { const n = { ...x }; delete n[s.name]; return n; })} className="rounded-full border border-white/20 px-3 py-1 text-paper hover:bg-white/5">Hide</button>}
                    <button onClick={() => { if (confirm(`Delete "${s.name}"? This can't be undone.`)) act({ action: "delete", name: s.name }); }} className="rounded-full border border-red-400/40 px-3 py-1 text-red-200 hover:bg-red-500/10">Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {v && v.log.length > 0 && (
          <section className="hud-glass rounded-2xl p-4" aria-labelledby="log-h">
            <h4 id="log-h" className="mb-2 text-sm text-mist">Access log</h4>
            <ul className="space-y-1 text-xs">
              {v.log.map((l, i) => (
                <li key={i} className={l.action === "wrong code" || l.action === "locked" ? "text-amber-300" : "text-paper/80"}>
                  {when(l.at)} · <span className="text-paper">{l.agent}</span> {l.action}{l.names.length ? `: ${l.names.join(", ")}` : ""}
                  {l.via && l.via !== l.agent && l.via !== "dashboard" ? <span className="text-mist"> (through {l.via})</span> : null}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

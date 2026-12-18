"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DOMAINS, type DomainId, type Graph } from "@/lib/domains";
import Drawer from "./Drawer";
import Capture from "./Capture";
import ListView from "./ListView";
import ProjectsView from "./ProjectsView";
import MessagesView from "./MessagesView";
import SecretsView from "./SecretsView";

const Scene = dynamic(() => import("./Scene"), { ssr: false, loading: () => <div className="scene-loading">Fluffing the clouds…</div> });

type Health = { vault: { ok: boolean; notes: number; encrypted?: boolean }; hindsight: "online" | "offline" | "unconfigured"; mcp: string; authRequired: boolean };
type Hit = { id: string; title: string; domain: DomainId; excerpt: string };

export default function ZenBrain() {
  const [graph, setGraph] = useState<Graph | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [focusIsland, setFocusIsland] = useState<DomainId | null>(null);
  const [visible, setVisible] = useState<Set<DomainId>>(() => new Set(DOMAINS.map((d) => d.id)));
  const [view, setView] = useState<"3d" | "list" | "projects" | "messages" | "secrets">("3d");
  const [unread, setUnread] = useState(0);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [ripples, setRipples] = useState<Record<string, number>>({});
  const [captureOpen, setCaptureOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGraph = useCallback(async () => {
    try {
      const r = await fetch("/api/graph", { cache: "no-store" });
      setGraph(await r.json());
    } catch { setError("Could not reach the vault API"); }
  }, []);
  const loadHealth = useCallback(async () => {
    try { setHealth(await (await fetch("/api/health", { cache: "no-store" })).json()); } catch { setHealth(null); }
  }, []);

  const loadUnread = useCallback(async () => {
    try {
      const r = await fetch("/api/board", { cache: "no-store" });
      if (!r.ok) return;
      const { messages } = await r.json() as { messages: { from: string; to: string; read_by: { name: string }[] }[] };
      const owner = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "") === "owner";
      setUnread(messages.filter((m) => (owner(m.to) || (m.to === "all" && !owner(m.from))) && !m.read_by.some((x) => owner(x.name))).length);
    } catch { /* offline */ }
  }, []);
  useEffect(() => { loadUnread(); const t = setInterval(loadUnread, 60_000); return () => clearInterval(t); }, [loadUnread]);

  useEffect(() => {
    if (window.matchMedia("(max-width: 640px)").matches) setView("list");
    loadGraph(); loadHealth();
    const t = setInterval(loadHealth, 30_000);
    return () => clearInterval(t);
  }, [loadGraph, loadHealth]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCaptureOpen((v) => !v); }
      if (e.key === "Escape") { setCaptureOpen(false); setSelected(null); setFocusIsland(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const ripple = useCallback((ids: string[]) => {
    const now = performance.now();
    setRipples((r) => ({ ...r, ...Object.fromEntries(ids.map((id, i) => [id, now + i * 120])) }));
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) { setHits([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const { results } = await (await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })).json();
        setHits(results);
        ripple(results.slice(0, 6).map((h: Hit) => h.id));
      } catch { /* aborted */ }
    }, 180);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [query, ripple]);

  const selectNote = useCallback((id: string) => { setSelected(id); setFocusIsland(null); ripple([id]); }, [ripple]);
  const highlight = useMemo(() => new Set(hits.map((h) => h.id)), [hits]);
  const toggleDomain = (d: DomainId) => setVisible((s) => {
    const n = new Set(s);
    if (n.has(d) && n.size === 1) return new Set(DOMAINS.map((x) => x.id));
    if (n.size === DOMAINS.length) return new Set([d]);
    if (n.has(d)) n.delete(d); else n.add(d);
    return n;
  });

  const onCaptured = async (id: string) => {
    await loadGraph(); await loadHealth();
    setCaptureOpen(false);
    selectNote(id);
  };

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-ink text-paper">
      <div className="absolute inset-0">
        {graph && view === "3d" && (
          <Scene graph={graph} selected={selected} focusIsland={focusIsland} visibleDomains={visible} highlight={highlight}
            ripples={ripples} onSelectNote={selectNote} onSelectIsland={(d) => { setSelected(null); setFocusIsland(d); }} />
        )}
        {graph && view === "list" && <ListView graph={graph} visible={visible} selected={selected} onSelect={selectNote} />}
        {view === "projects" && <ProjectsView onOpen={selectNote} />}
        {view === "messages" && <MessagesView onUnread={setUnread} />}
        {view === "secrets" && <SecretsView />}
        {!graph && !error && <div className="scene-loading">Gathering memories…</div>}
        {error && <div className="scene-loading text-red-300">{error}</div>}
      </div>

      {/* HUD */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col gap-2 p-3 sm:p-4">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="mr-1 flex items-baseline gap-2">
            <span className="font-script text-2xl text-paper">ZenBrain</span>
            <span className="hidden text-xs text-mist sm:inline">♡ second brain</span>
          </div>
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your brain…"
              className="hud-glass w-full rounded-full px-4 py-2 text-sm outline-none placeholder:text-mist focus:ring-1 focus:ring-rose/60" />
            {hits.length > 0 && (
              <ul className="hud-glass absolute mt-2 max-h-80 w-full overflow-auto rounded-2xl p-1 text-sm">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button onClick={() => { selectNote(h.id); setQuery(""); }} className="w-full rounded-xl px-3 py-2 text-left hover:bg-white/5">
                      <div className="text-paper">{h.title}</div>
                      <div className="truncate text-xs text-mist">{h.domain.slice(3)} · {h.excerpt}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="hud-glass flex rounded-full p-0.5 text-xs">
            {(["3d", "list", "projects", "messages", "secrets"] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={`relative rounded-full px-3 py-1.5 ${view === v ? "bg-rose/20 text-rose" : "text-mist"}`}>
                {v === "3d" ? "3D" : v === "list" ? "List" : v === "projects" ? "Projects" : v === "messages" ? "Messages" : "Secrets"}
                {v === "messages" && unread > 0 && <span className="ml-1 rounded-full bg-rose px-1.5 text-[10px] font-bold text-ink" aria-label={`${unread} unread`}>{unread}</span>}
              </button>
            ))}
          </div>
          <StatusPill health={health} />
        </div>
        <nav className={`pointer-events-auto flex gap-1.5 overflow-x-auto pb-1 ${view === "projects" || view === "messages" || view === "secrets" ? "hidden" : ""}`}>
          {DOMAINS.map((d) => (
            <button key={d.id} onClick={() => toggleDomain(d.id)} onDoubleClick={() => { setSelected(null); setFocusIsland(d.id); }}
              className={`hud-glass shrink-0 rounded-full px-3 py-1 text-xs transition ${visible.has(d.id) ? "text-paper" : "text-mist/50"}`}>
              <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: d.hue, opacity: visible.has(d.id) ? 1 : 0.3 }} />
              {d.label}
            </button>
          ))}
        </nav>
      </header>

      <Drawer id={selected} onClose={() => setSelected(null)} onNavigate={selectNote} />

      <button onClick={() => setCaptureOpen(true)} aria-label="Quick capture (⌘K)"
        className="hud-glass fixed bottom-5 left-5 z-30 flex h-12 items-center gap-2 rounded-full px-4 text-sm text-rose shadow-lg shadow-black/40 transition hover:bg-rose/10">
        <span className="text-lg leading-none">♡</span><span className="hidden sm:inline">Capture</span><kbd className="hidden rounded border border-white/10 px-1.5 text-[10px] text-mist sm:inline">⌘K</kbd>
      </button>
      {captureOpen && <Capture onClose={() => setCaptureOpen(false)} onSaved={onCaptured} authRequired={!!health?.authRequired} />}
    </main>
  );
}

function StatusPill({ health }: { health: Health | null }) {
  const h = health?.hindsight;
  const dot = !health ? "bg-red-400" : h === "online" ? "bg-emerald-400" : h === "offline" ? "bg-amber-400" : "bg-mist";
  const label = !health ? "API offline" : `${health.vault.encrypted ? "🔒 encrypted · " : ""}${health.vault.notes} notes · Hindsight ${h === "online" ? "live" : h} · MCP ${health.mcp}`;
  return (
    <div className="hud-glass flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-mist" title={label}>
      <span className={`h-2 w-2 rounded-full ${dot} ${h === "online" ? "animate-pulse" : ""}`} />
      <span className="hidden md:inline">{label}</span>
      <span className="md:hidden">{health?.vault.notes ?? "–"}</span>
    </div>
  );
}

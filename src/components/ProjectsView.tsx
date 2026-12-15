"use client";

import { useCallback, useEffect, useState } from "react";

type Project = { project: string; id: string; updated: string | null; last_agent: string | null; overview: string; status: string[]; next: string[]; sessions: number };

/** Projects view: one card per project brief, newest first. Clicking a card opens the full brief. */
export default function ProjectsView({ onOpen }: { onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [overview, setOverview] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => fetch("/api/projects", { cache: "no-store" })
    .then(async (r) => (r.ok ? setProjects(await r.json()) : setError("Couldn't load projects."))), []);
  useEffect(() => { load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const r = await fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: name, overview }) });
    if (!r.ok) return setError((await r.json().catch(() => ({}))).error ?? "Couldn't create the project.");
    const { project } = await r.json();
    setAdding(false); setName(""); setOverview("");
    await load();
    onOpen(`06-AI-Notes/Projects/${project}`);
  }

  const shown = (projects ?? []).filter((p) => p.project.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="h-full overflow-y-auto px-4 pt-32 pb-28 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto flex items-center gap-2 font-script text-2xl text-paper">
            Projects <span className="font-sans text-xs text-mist">{projects?.length ?? "…"}</span>
          </h3>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter projects…"
            className="hud-glass w-44 rounded-full px-3 py-1.5 text-sm outline-none placeholder:text-mist" />
          <button onClick={() => setAdding((v) => !v)} className="rounded-full bg-gradient-to-br from-[#ff4fa3] to-[#c86bff] px-4 py-1.5 text-sm font-bold">
            {adding ? "Cancel" : "+ New project"}
          </button>
        </div>

        {adding && (
          <form onSubmit={create} className="hud-glass space-y-2 rounded-2xl p-4">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" maxLength={70} autoFocus
              className="w-full rounded-xl border border-white/20 bg-black/30 px-3 py-2 text-paper outline-none placeholder:text-mist" />
            <textarea value={overview} onChange={(e) => setOverview(e.target.value)} placeholder="What is it? (optional — AIs read this first)" rows={2}
              className="w-full rounded-xl border border-white/20 bg-black/30 px-3 py-2 text-sm text-paper outline-none placeholder:text-mist" />
            <button disabled={!name.trim()} className="rounded-full bg-rose/80 px-4 py-1.5 text-sm font-bold disabled:opacity-50">Create</button>
          </form>
        )}
        {error && <p className="rounded-xl bg-red-500/25 px-4 py-2 text-sm">{error}</p>}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((p) => (
            <button key={p.project} onClick={() => onOpen(p.id)} className="hud-glass flex flex-col rounded-2xl p-4 text-left transition hover:border-rose/40">
              <div className="text-base font-bold text-paper">{p.project}</div>
              <div className="text-[11px] text-mist">
                {p.updated ? `Updated ${p.updated}` : "Not updated yet"}{p.last_agent ? ` · ${p.last_agent}` : ""} · {p.sessions} session{p.sessions === 1 ? "" : "s"}
              </div>
              {p.overview && <p className="mt-2 line-clamp-2 text-xs text-paper/80">{p.overview}</p>}
              {p.status[0] && <p className="mt-2 line-clamp-2 text-xs text-mist"><span className="text-rose/80">Status: </span>{p.status[0]}</p>}
              {p.next.length > 0 && (
                <div className="mt-3 border-t border-white/10 pt-2 text-xs">
                  <div className="mb-1 text-rose/80">{p.next.length} open next step{p.next.length === 1 ? "" : "s"}</div>
                  <ul className="space-y-0.5 text-paper/80">
                    {p.next.slice(0, 3).map((n, i) => <li key={i} className="line-clamp-1">○ {n}</li>)}
                  </ul>
                </div>
              )}
            </button>
          ))}
          {projects && shown.length === 0 && <p className="text-sm text-mist">No projects match.</p>}
        </div>
      </div>
    </div>
  );
}

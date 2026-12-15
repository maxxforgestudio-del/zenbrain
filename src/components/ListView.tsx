"use client";

import { DOMAINS, type DomainId, type Graph } from "@/lib/domains";

export default function ListView({ graph, visible, selected, onSelect }: { graph: Graph; visible: Set<DomainId>; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <div className="h-full overflow-y-auto px-4 pt-32 pb-28 sm:px-8">
      <div className="mx-auto grid max-w-5xl gap-8">
        {DOMAINS.filter((d) => visible.has(d.id)).map((d) => {
          const notes = graph.notes.filter((n) => n.domain === d.id).sort((a, b) => b.weight - a.weight);
          return (
            <section key={d.id}>
              <h3 className="mb-3 flex items-center gap-2 font-script text-xl text-paper">
                <span className="h-2 w-2 rounded-full" style={{ background: d.hue }} />{d.label}
                <span className="text-xs text-mist">{notes.length}</span>
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {notes.map((n) => (
                  <button key={n.id} onClick={() => onSelect(n.id)}
                    className={`hud-glass rounded-2xl p-4 text-left transition hover:border-rose/30 ${selected === n.id ? "ring-1 ring-rose/60" : ""}`}>
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-[#ff4fa3]" style={{ boxShadow: `0 0 ${6 + n.weight * 14}px #ff4fa3`, opacity: 0.5 + n.weight / 2 }} />
                      <span className="text-sm text-paper">{n.title}</span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-mist">{n.excerpt}</p>
                    <div className="mt-2 text-[11px] text-rose/70">{n.links.length + n.backlinks.length} connections</div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

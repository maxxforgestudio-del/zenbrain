"use client";

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Note } from "@/lib/domains";

const WIKI = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;

export default function Drawer({ id, onClose, onNavigate }: { id: string | null; onClose: () => void; onNavigate: (id: string) => void }) {
  const [note, setNote] = useState<Note | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!id) return;
    let live = true;
    fetch(`/api/note?id=${encodeURIComponent(id)}`).then((r) => r.json()).then((n: Note) => { if (live) setNote(n); });
    return () => { live = false; };
  }, [id]);

  useEffect(() => {
    if (!note) return;
    const ids = [...note.links, ...note.backlinks];
    fetch("/api/graph").then((r) => r.json()).then((g: { notes: { id: string; title: string }[] }) =>
      setTitles(Object.fromEntries(g.notes.filter((n) => ids.includes(n.id)).map((n) => [n.id, n.title]))));
  }, [note]);

  const open = !!id && !!note && note.id === id;
  // Turn [[Wiki Links]] into in-app anchors resolved against this note's outgoing links.
  const body = note?.body.replace(WIKI, (_, target: string, alias?: string) => {
    const t = target.trim().toLowerCase();
    const hit = note.links.find((l) => l.toLowerCase().endsWith(`/${t}`) || titles[l]?.toLowerCase() === t);
    return hit ? `[${alias ?? target}](#zen=${encodeURIComponent(hit)})` : `*${alias ?? target}*`;
  }) ?? "";

  return (
    <aside className={`shoji fixed inset-y-0 right-0 z-40 flex w-full flex-col transition-transform duration-500 ease-[cubic-bezier(.2,.8,.2,1)] sm:w-[440px] ${open ? "translate-x-0" : "translate-x-full"}`}>
      {note && (
        <>
          <div className="flex items-start justify-between gap-3 border-b border-white/5 px-6 pt-6 pb-4">
            <div>
              <div className="text-[11px] tracking-[0.2em] text-rose/80 uppercase">{note.domain.slice(3)}</div>
              <h2 className="mt-1 font-bold text-2xl text-paper">{note.title}</h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {note.tags.map((t) => <span key={t} className="rounded-full border border-rose/25 px-2 py-0.5 text-[11px] text-rose/90">#{t}</span>)}
                {note.updated && <span className="px-1 py-0.5 text-[11px] text-mist">updated {note.updated}</span>}
              </div>
            </div>
            <button onClick={onClose} className="rounded-full p-2 text-mist hover:bg-white/5 hover:text-paper" aria-label="Close">✕</button>
          </div>
          <div className="prose-zen flex-1 overflow-y-auto px-6 py-5">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
              a: ({ href, children }) => href?.startsWith("#zen=")
                ? <a href={href} onClick={(e) => { e.preventDefault(); onNavigate(decodeURIComponent(href.slice(5))); }} className="wikilink">{children}</a>
                : <a href={href} target="_blank" rel="noreferrer">{children}</a>,
            }}>{body}</ReactMarkdown>
          </div>
          {note.backlinks.length > 0 && (
            <div className="border-t border-white/5 px-6 py-4">
              <div className="mb-2 text-[11px] tracking-[0.2em] text-mist uppercase">Backlinks</div>
              <div className="flex flex-wrap gap-2">
                {note.backlinks.map((b) => (
                  <button key={b} onClick={() => onNavigate(b)} className="rounded-full bg-rose/10 px-3 py-1 text-xs text-rose hover:bg-rose/20">
                    ← {titles[b] ?? b.split("/").pop()}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </aside>
  );
}

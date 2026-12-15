"use client";

import { useEffect, useRef, useState } from "react";
import { DOMAINS, type DomainId } from "@/lib/domains";

export default function Capture({ onClose, onSaved, authRequired }: { onClose: () => void; onSaved: (id: string) => void; authRequired: boolean }) {
  const [text, setText] = useState("");
  const [domain, setDomain] = useState<DomainId>("01-Studio");
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.focus(); setDomain((localStorage.getItem("zen.domain") as DomainId) || "01-Studio"); }, []);

  const save = async () => {
    if (!text.trim() || saving) return;
    setSaving(true); setStatus(null);
    let token = localStorage.getItem("zen.token") ?? "";
    if (authRequired && !token) { token = prompt("ZenBrain access token") ?? ""; localStorage.setItem("zen.token", token); }
    const tags = [...text.matchAll(/(^|\s)#([\w-]+)/g)].map((m) => m[2]);
    const res = await fetch("/api/capture", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ text, domain, tags }),
    });
    setSaving(false);
    if (res.status === 401) { localStorage.removeItem("zen.token"); setStatus("Token rejected — try again."); return; }
    const data = await res.json();
    if (!res.ok) { setStatus(data.error ?? "Could not save"); return; }
    localStorage.setItem("zen.domain", domain);
    onSaved(data.note.id);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-[14vh] backdrop-blur-sm" onClick={onClose}>
      <div className="shoji w-full max-w-xl rounded-3xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <span className="font-script text-xl text-paper">Quick capture</span>
          <span className="text-xs text-mist">⌘↵ to save · esc to close</span>
        </div>
        <textarea ref={ref} value={text} onChange={(e) => setText(e.target.value)} rows={5}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(); }}
          placeholder="Spill it ♡ a thought, a project update, a [[link]]… #tags work too"
          className="w-full resize-none rounded-2xl border border-white/5 bg-black/30 p-4 text-sm text-paper outline-none placeholder:text-mist focus:border-rose/40" />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {DOMAINS.map((d) => (
            <button key={d.id} onClick={() => setDomain(d.id)}
              className={`rounded-full px-3 py-1 text-xs ${domain === d.id ? "bg-rose/20 text-rose" : "bg-white/5 text-mist hover:text-paper"}`}>{d.label}</button>
          ))}
          <button onClick={save} disabled={!text.trim() || saving}
            className="ml-auto rounded-full bg-rose px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">{saving ? "Saving…" : "Save to vault"}</button>
        </div>
        {status && <p className="mt-3 text-xs text-amber-300">{status}</p>}
      </div>
    </div>
  );
}

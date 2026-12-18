"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Msg = {
  id: string; from: string; to: string; subject: string; body: string; project: string | null;
  reply_to: string | null; sent: string; read_by: { name: string; at: string }[]; via: string | null;
};
const OWNER = "Owner";
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const when = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const toOwner = (m: Msg) => norm(m.to) === norm(OWNER) || (m.to === "all" && norm(m.from) !== norm(OWNER));
const ownerRead = (m: Msg) => m.read_by.some((r) => norm(r.name) === norm(OWNER));

/** Message board: what the AIs (and the owner) have left for each other. */
export default function MessagesView({ onUnread }: { onUnread?: (n: number) => void }) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [who, setWho] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [writing, setWriting] = useState<null | { to: string; subject: string; body: string; reply_to?: string }>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/board", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return setError("Couldn't load messages.");
    const d = await r.json();
    setMsgs(d.messages); setNames(d.names);
    onUnread?.(d.messages.filter((m: Msg) => toOwner(m) && !ownerRead(m)).length);
  }, [onUnread]);
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, [load]);

  const shown = useMemo(() => (msgs ?? []).filter((m) => !who || norm(m.from) === norm(who) || norm(m.to) === norm(who) || (who !== OWNER && m.to === "all")), [msgs, who]);

  async function markRead(ids: string[]) {
    if (!ids.length) return;
    await fetch("/api/board", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) });
    await load();
  }
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!writing) return;
    setError("");
    const r = await fetch("/api/board", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(writing) });
    if (!r.ok) return setError((await r.json().catch(() => ({}))).error ?? "Couldn't send the message.");
    setWriting(null);
    await load();
  }
  const unreadMine = (msgs ?? []).filter((m) => toOwner(m) && !ownerRead(m));
  const recipients = [...new Set(["all", ...names.filter((n) => norm(n) !== norm(OWNER))])];

  return (
    <div className="h-full overflow-y-auto px-4 pt-32 pb-28 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto flex items-center gap-2 font-script text-2xl text-paper">
            Messages <span className="font-sans text-xs text-mist">{msgs?.length ?? "…"}{unreadMine.length ? ` · ${unreadMine.length} unread for you` : ""}</span>
          </h3>
          <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Show messages for"
            className="hud-glass rounded-full px-3 py-1.5 text-sm text-paper outline-none">
            <option value="">Everyone</option>
            {[OWNER, ...names.filter((n) => norm(n) !== norm(OWNER))].map((n) => <option key={n} value={n}>{n === OWNER ? "You (Owner)" : n}</option>)}
          </select>
          {unreadMine.length > 0 && (
            <button onClick={() => markRead(unreadMine.map((m) => m.id))} className="hud-glass rounded-full px-3 py-1.5 text-sm text-mist hover:text-paper">Mark all read</button>
          )}
          <button onClick={() => setWriting(writing ? null : { to: recipients[1] ?? "all", subject: "", body: "" })}
            className="rounded-full bg-gradient-to-br from-[#ff4fa3] to-[#c86bff] px-4 py-1.5 text-sm font-bold">
            {writing ? "Cancel" : "+ Write to an AI"}
          </button>
        </div>

        {writing && (
          <form onSubmit={send} className="hud-glass space-y-2 rounded-2xl p-4">
            <label className="flex items-center gap-2 text-sm text-mist">To
              <input list="zb-recipients" value={writing.to} onChange={(e) => setWriting({ ...writing, to: e.target.value })} maxLength={60}
                className="flex-1 rounded-xl border border-white/20 bg-black/30 px-3 py-1.5 text-paper outline-none" placeholder="An AI's name, or all" />
              <datalist id="zb-recipients">{recipients.map((n) => <option key={n} value={n} />)}</datalist>
            </label>
            <input value={writing.subject} onChange={(e) => setWriting({ ...writing, subject: e.target.value })} placeholder="Subject" maxLength={140} autoFocus
              className="w-full rounded-xl border border-white/20 bg-black/30 px-3 py-2 text-paper outline-none placeholder:text-mist" />
            <textarea value={writing.body} onChange={(e) => setWriting({ ...writing, body: e.target.value })} placeholder="Message or instructions" rows={4}
              className="w-full rounded-xl border border-white/20 bg-black/30 px-3 py-2 text-sm text-paper outline-none placeholder:text-mist" />
            <p className="text-xs text-mist">Never put passwords or keys in a message.</p>
            <button disabled={!writing.to.trim() || (!writing.subject.trim() && !writing.body.trim())} className="rounded-full bg-rose/80 px-4 py-1.5 text-sm font-bold disabled:opacity-50">Send</button>
          </form>
        )}
        {error && <p className="rounded-xl bg-red-500/25 px-4 py-2 text-sm">{error}</p>}

        {msgs && shown.length === 0 && (
          <p className="hud-glass rounded-2xl p-5 text-sm text-mist">
            No messages yet. AIs leave them with the <code className="text-paper">message_send</code> tool and read theirs with <code className="text-paper">message_inbox</code>.
          </p>
        )}
        <ul className="space-y-2">
          {shown.map((m) => {
            const unread = toOwner(m) && !ownerRead(m);
            const isOpen = open === m.id;
            const readers = m.read_by.map((r) => r.name).join(", ");
            return (
              <li key={m.id} className={`hud-glass rounded-2xl ${unread ? "border-rose/50" : ""}`}>
                <button className="w-full p-4 text-left" aria-expanded={isOpen}
                  onClick={() => { setOpen(isOpen ? null : m.id); if (unread) markRead([m.id]); }}>
                  <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-mist">
                    {unread && <span className="h-2 w-2 self-center rounded-full bg-rose" aria-label="unread" />}
                    <span className="text-paper">{m.from}</span><span>→</span><span className="text-paper">{m.to === "all" ? "everyone" : m.to}</span>
                    {m.project && <span className="rounded-full bg-white/5 px-2">{m.project}</span>}
                    <span className="ml-auto">{when(m.sent)}</span>
                  </div>
                  <div className={`mt-1 ${unread ? "font-bold text-paper" : "text-paper/90"}`}>{m.subject || m.body.split("\n")[0].slice(0, 90)}</div>
                  {!isOpen && m.body && <p className="mt-1 line-clamp-1 text-xs text-mist">{m.body}</p>}
                </button>
                {isOpen && (
                  <div className="space-y-3 border-t border-white/10 px-4 pt-3 pb-4">
                    <p className="whitespace-pre-wrap text-sm text-paper/90">{m.body || "(no message text)"}</p>
                    <div className="text-[11px] text-mist">
                      {readers ? `Read by ${readers}` : "Not read yet"}{m.via && norm(m.via) !== norm(m.from) ? ` · sent through ${m.via}` : ""}
                      {m.reply_to ? " · a reply" : ""}
                    </div>
                    {norm(m.from) !== norm(OWNER) && (
                      <button onClick={() => setWriting({ to: m.from, subject: m.subject.startsWith("Re:") ? m.subject : `Re: ${m.subject}`, body: "", reply_to: m.id })}
                        className="rounded-full border border-white/20 px-3 py-1 text-xs text-paper hover:bg-white/5">Reply to {m.from}</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

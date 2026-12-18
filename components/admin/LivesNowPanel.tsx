"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { AdminLiveRow, LiveBlockRow } from "@/lib/live-safety-server";

// Admin → Content → Notes Live → Lives on now (v0.254.0, lib/live-safety-server.ts): every profile live on right now (any audience), with
// End live, and the members stopped from going live, with a box to add one and Allow again. Trust & safety and Product.
// Reports on a live (a host reported from the player) are in Admin → Reports, as before.
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

export default function LivesNowPanel({ user }: { user: User }) {
  const [lives, setLives] = useState<AdminLiveRow[] | null>(null);
  const [blocks, setBlocks] = useState<LiveBlockRow[]>([]);
  const [msg, setMsg] = useState("");
  const [who, setWho] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const call = useCallback(async (body?: Record<string, unknown>) => {
    const r = await fetch("/api/admin/lives", {
      method: body ? "POST" : "GET", ...(body ? { body: JSON.stringify(body) } : {}),
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    return j;
  }, [user]);
  const load = useCallback(() => call().then((j) => { setLives(j.lives); setBlocks(j.blocks); }).catch((e) => setMsg(e.message)), [call]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, [load]);
  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMsg("");
    try { await call(body); setMsg(done); await load(); } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't do that."); }
    finally { setBusy(false); }
  };
  const end = (l: AdminLiveRow) => {
    const why = window.prompt(`End "${l.title}" by @${l.hostUsername} for everyone? A short note for the log (optional):`, "");
    if (why === null) return;
    void act({ action: "end", id: l.id, note: why }, `Ended @${l.hostUsername}'s live.`);
  };
  return (
    <section className="mt-10" aria-labelledby="lives-now">
      <h2 id="lives-now" className="font-display text-2xl text-ink">Lives on now</h2>
      <p className="mt-1 text-sm text-slate">Every member can go live from their profile, ClockIt-Na and NotesCube (switch: Audio rooms → Go live). Lives that break the rules can be ended here, and a member can be stopped from going live. Reports on a live are in Admin → Reports.</p>
      {msg && <p className="mt-3 text-sm text-crimson" role="status">{msg}</p>}
      {lives === null ? <p className="mt-4 text-sm text-slate">Loading…</p> : lives.length === 0 ? <p className="mt-4 text-sm text-slate">Nobody is live right now.</p> : (
        <table className="mt-4 w-full border-collapse text-sm">
          <thead><tr className="border-b border-rule text-left text-xs uppercase tracking-wide text-slate"><th className="py-2 pr-3">Live</th><th className="px-2">Host</th><th className="px-2">Who can watch</th><th className="px-2">Watching</th><th className="px-2">On for</th><th /></tr></thead>
          <tbody>
            {lives.map((l) => (
              <tr key={l.id} className="border-b border-rule">
                <td className="py-2 pr-3"><a href={`/live/${l.id}`} target="_blank" rel="noreferrer" className="font-semibold text-ink underline">{l.title}</a>{l.cube && <span className="ml-1.5 text-xs text-slate">· NotesCube</span>}{l.recording && <span className="ml-1.5 text-xs text-slate">· recording</span>}</td>
                <td className="px-2">@{l.hostUsername}</td>
                <td className="px-2">{l.audience}</td>
                <td className="px-2">{l.watching.toLocaleString("en-GB")}</td>
                <td className="px-2">{ago(l.startedAt)}</td>
                <td className="py-2 pl-2 text-right whitespace-nowrap">
                  <button type="button" disabled={busy} onClick={() => end(l)} className="rounded border border-crimson px-2.5 py-1 text-xs font-bold text-crimson disabled:opacity-50">End live</button>
                  <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Stop @${l.hostUsername} going live? Their live ends now too.`)) void act({ action: "block", who: l.hostUsername }, `@${l.hostUsername} can't go live now.`); }} className="ml-2 rounded border border-rule px-2.5 py-1 text-xs font-bold text-ink disabled:opacity-50">Stop going live</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="mt-8 font-ui text-lg font-bold text-ink">Can&apos;t go live</h3>
      <p className="mt-1 text-sm text-slate">They can still watch lives and use everything else. Teen-mode, child and suspended accounts can never go live, so they aren&apos;t listed.</p>
      <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (who.trim()) void act({ action: "block", who, note }, `${who.trim().replace(/^@?/, "@")} can't go live now.`).then(() => { setWho(""); setNote(""); }); }}>
        <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="@username" aria-label="Username" className="w-44 rounded border border-rule px-2 py-1.5 text-sm" />
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Why (for the log)" aria-label="Why" className="min-w-0 flex-1 rounded border border-rule px-2 py-1.5 text-sm" />
        <button type="submit" disabled={busy || !who.trim()} className="btn-primary disabled:opacity-50">Stop going live</button>
      </form>
      {blocks.length > 0 && (
        <ul className="mt-4 divide-y divide-rule rounded border border-rule text-sm">
          {blocks.map((b) => (
            <li key={b.uid} className="flex items-center justify-between gap-3 p-3">
              <span className="min-w-0"><b className="text-ink">{b.username ? `@${b.username}` : b.uid}</b>{b.name && b.name !== b.username ? <span className="text-slate"> · {b.name}</span> : null}<span className="block text-xs text-slate">Since {b.at.slice(0, 10)}{b.note ? ` · ${b.note}` : ""}</span></span>
              <button type="button" disabled={busy} onClick={() => void act({ action: "unblock", who: b.username || b.uid }, `${b.username ? `@${b.username}` : "They"} can go live again.`)} className="shrink-0 rounded border border-rule px-2.5 py-1 text-xs font-bold text-ink disabled:opacity-50">Allow again</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

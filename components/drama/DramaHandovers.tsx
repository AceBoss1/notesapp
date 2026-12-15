"use client";
// Handing a series over to another writer (Adams, 15 Dec 2026: "Build way to hand over"; lib/drama-handover-server.ts). The studio
// shows offers made to this member (Accept or Decline) and by them (Cancel), and a Hand over form for each Season 1 they own.
import { useState } from "react";
import type { User } from "firebase/auth";
import { jobsApi } from "@/components/jobs/useAuthUser";
import type { DramaCard } from "@/lib/drama";
import type { DramaHandover } from "@/lib/drama-handover-server";

export type Handovers = { incoming: DramaHandover[]; outgoing: DramaHandover[] };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function HandoverInbox({ user, ho, reload }: { user: User; ho: Handovers | null; reload: () => void }) {
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  if (!ho || (!ho.incoming.length && !ho.outgoing.length && !note)) return null;
  const act = async (key: string, body: Record<string, unknown>, done: string) => {
    setBusy(key); setNote("");
    try { await jobsApi(user, "/api/drama", body); setNote(done); reload(); }
    catch (e) { setNote((e as Error).message); }
    finally { setBusy(""); }
  };
  return (
    <section className="rounded-3xl border border-[#d8b45a]/40 bg-[#2a1d08]/60 p-5" data-handovers>
      <h2 className="text-lg font-semibold text-white">Hand-overs</h2>
      <ul className="mt-3 space-y-3">
        {ho.incoming.map((o) => (
          <li key={`in-${o.seriesId}`} className="rounded-2xl border border-white/10 p-3 text-sm text-white/80">
            <p><b className="text-white">{o.fromName}</b>{o.fromUsername ? ` (@${o.fromUsername})` : ""} wants to hand <b className="text-white">{o.title}</b>{o.seasons > 1 ? ` and its ${o.seasons - 1} later season${o.seasons > 2 ? "s" : ""}` : ""} over to you.</p>
            <p className="mt-1 text-xs text-white/55">If you accept, it moves to your studio and your author card, and unlocks from then on earn for you. Open until {day(o.expiresAt)}.</p>
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={!!busy} onClick={() => void act(`a-${o.seriesId}`, { action: "handover-answer", id: o.seriesId, accept: true }, `"${o.title}" is yours now.`)} className="rounded-full bg-[#d8b45a] px-4 py-1.5 font-semibold text-black disabled:opacity-50">{busy === `a-${o.seriesId}` ? "Accepting…" : "Accept"}</button>
              <button type="button" disabled={!!busy} onClick={() => void act(`d-${o.seriesId}`, { action: "handover-answer", id: o.seriesId, accept: false }, `You declined "${o.title}".`)} className="rounded-full border border-white/25 px-4 py-1.5 text-white disabled:opacity-50">Decline</button>
            </div>
          </li>
        ))}
        {ho.outgoing.map((o) => (
          <li key={`out-${o.seriesId}`} className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 p-3 text-sm text-white/80">
            <p className="min-w-0 flex-1"><b className="text-white">{o.title}</b> is offered to {o.toName} (@{o.toUsername}). It stays yours until they accept, up to {day(o.expiresAt)}.</p>
            <button type="button" disabled={!!busy} onClick={() => void act(`c-${o.seriesId}`, { action: "handover-cancel", id: o.seriesId }, `The offer of "${o.title}" is cancelled.`)} className="rounded-full border border-white/25 px-3 py-1 text-white disabled:opacity-50">Cancel</button>
          </li>
        ))}
      </ul>
      {note && <p role="status" className="mt-3 text-sm text-[#e8cf8a]">{note}</p>}
    </section>
  );
}

// "Hand over" on a Season 1 the member owns: the other writer's @username, a confirm, then the offer.
export function HandoverButton({ user, series, offered, reload }: { user: User; series: DramaCard; offered: boolean; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  if (series.seasonOf || offered) return null;
  const send = async () => {
    const name = to.trim().replace(/^@/, "");
    if (!name) return;
    if (!window.confirm(`Offer "${series.title}" and all its seasons to @${name}? Nothing moves until they accept. Once they do, it's theirs: you won't be able to edit it, and new unlocks earn for them.`)) return;
    setBusy(true); setNote("");
    try { await jobsApi(user, "/api/drama", { action: "handover", id: series.id, to: name }); setOpen(false); setTo(""); reload(); }
    catch (e) { setNote((e as Error).message); }
    finally { setBusy(false); }
  };
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="rounded-full border border-white/20 px-3 py-1 text-sm text-white" data-handover-button>Hand over</button>;
  return (
    <div className="flex w-full flex-wrap items-center gap-2 pt-1">
      <label className="sr-only" htmlFor={`ho-${series.id}`}>Writer to hand it to</label>
      <input id={`ho-${series.id}`} value={to} onChange={(e) => setTo(e.target.value)} placeholder="@username of the writer" autoComplete="off"
        className="min-w-0 flex-1 rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-sm text-white" />
      <button type="button" disabled={busy || !to.trim()} onClick={() => void send()} className="rounded-full bg-[#9b1b1b] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Sending…" : "Offer it"}</button>
      <button type="button" onClick={() => { setOpen(false); setNote(""); }} className="text-sm text-white/60 underline">Close</button>
      {note && <p role="alert" className="w-full text-xs text-amber-300">{note}</p>}
    </div>
  );
}

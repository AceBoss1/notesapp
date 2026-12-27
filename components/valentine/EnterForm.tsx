"use client";

import { useState } from "react";
import Link from "@/components/IntentLink";
import Help from "@/components/valentine/Help";
import { Note, Tag, wide } from "@/components/valentine/Views";
import { PROMISES, allPromised, entryId, type EntryKind } from "@/lib/valentine";
import type { Enterable, MyValentine } from "@/lib/valentine-server";

// Entering a story: pick one of your tagged videos or lives, tick the three boxes, enter. The boxes are never ticked for anyone.
const KIND: Record<EntryKind, string> = { clockit: "ClockIt-Na", cube: "NotesCube", live: "Live now" };
export default function EnterForm({ m, first, send, millionOpen }: { m: MyValentine; first?: string; send: (e: Enterable, promises: Record<string, boolean>, million: boolean) => Promise<string>; millionOpen?: boolean }) {
  const [pick, setPick] = useState(first && m.enterable.some((e) => entryId(e.kind, e.ref) === first) ? first : m.enterable.length === 1 ? entryId(m.enterable[0].kind, m.enterable[0].ref) : "");
  const [ok, setOk] = useState<Record<string, boolean>>({});
  const [million, setMillion] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const story = m.enterable.find((e) => entryId(e.kind, e.ref) === pick);
  const left = m.settings.maxEntries - m.entries.length;

  if (done !== null) return (
    <div className="space-y-4" role="status">
      <h1 className="font-display text-3xl text-ink">You&apos;re in 💌</h1>
      <p className="text-slate">Share your story, and send your link to people who aren&apos;t on #NotesApp yet. They count the most.</p>
      {done && <Note>{done}</Note>}
      <Link href="/valentine/points" className={wide}>See my points</Link>
    </div>
  );
  if (!m.enterable.length || left <= 0) return (
    <div className="space-y-4">
      <h1 className="font-display text-3xl text-ink">Enter with a video or live</h1>
      {left <= 0 ? <p className="text-slate">You&apos;ve entered {m.settings.maxEntries} stories, which is the most each creator can.</p> : (
        <>
          <p className="text-slate">Tell your story in a video or a live that everyone can see, and put one of these in the title or caption. Then come back here to enter it.</p>
          <p className="flex flex-wrap gap-2"><Tag tag="NaLoveDoAm" /><Tag tag="ForMyDayOnes" /><Tag tag="NaMyPersonBeThis" /></p>
          <Link href="/clockit/create" className={wide}>Make a ClockIt</Link>
          <Link href="/cube/studio" className="btn-ghost w-full">Upload to NotesCube</Link>
        </>
      )}
      {m.entries.length > 0 && <Link href="/valentine/points" className="btn-ghost w-full">See my points</Link>}
      <Help />
    </div>
  );
  const go = async () => {
    if (!story) return;
    setBusy(true); setError("");
    try { setDone(await send(story, ok, million)); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't enter it. Try again."); } finally { setBusy(false); }
  };
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      {m.enterable.length > 1 && (
        <fieldset>
          <legend className="font-display text-2xl text-ink">Which story?</legend>
          <div className="mt-3 space-y-2">
            {m.enterable.map((e) => { const id = entryId(e.kind, e.ref); return (
              <label key={id} className={`flex cursor-pointer items-start gap-3 rounded-xl2 border bg-card px-4 py-3 text-sm text-ink ${pick === id ? "border-crimson" : "border-rule"}`}>
                <input type="radio" name="story" checked={pick === id} onChange={() => setPick(id)} className="mt-1 h-4 w-4 accent-crimson" />
                <span><span className="block font-semibold">{e.title}</span><span className="text-xs text-slate">{KIND[e.kind]}</span></span>
              </label>
            ); })}
          </div>
        </fieldset>
      )}
      {story && (
        <>
          <div className="flex min-h-[170px] flex-col justify-end rounded-xl2 bg-[#33141d] p-4 text-white">
            <p className="text-xs text-white/70">{KIND[story.kind]}</p>
            <p className="mt-1 font-display text-2xl leading-tight">{story.title}</p>
          </div>
          <p className="flex flex-wrap gap-2">{story.tags.map((t) => <Tag key={t} tag={t} />)}</p>
          <h1 className="font-display text-2xl text-ink">Enter this story?</h1>
          {PROMISES.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-start gap-3 rounded-xl2 border border-rule bg-card px-4 py-3 text-[15px] text-ink">
              <input type="checkbox" checked={!!ok[p.id]} onChange={(e) => setOk((x) => ({ ...x, [p.id]: e.target.checked }))} className="mt-0.5 h-5 w-5 shrink-0 accent-crimson" />
              <span>{p.text}</span>
            </label>
          ))}
          <p className="text-sm"><Link href="/valentine/rules" target="_blank" className="font-semibold text-crimson underline">Read the challenge rules</Link></p>
          {millionOpen && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl2 border border-rule bg-card px-4 py-3 text-sm text-ink">
              <input type="checkbox" checked={million} onChange={(e) => setMillion(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-crimson" />
              <span><strong>Join the ₦1m challenge too</strong> (you can skip this). New members who follow you after you join can count in both. <Link href="/challenge" target="_blank" className="text-crimson underline">How it works</Link></span>
            </label>
          )}
          {error && <p className="rounded-lg bg-crimson/10 px-3 py-2 text-sm text-crimson" role="alert">{error}</p>}
          <button type="submit" disabled={busy || !allPromised(ok)} className={`${wide} disabled:opacity-50`}>{busy ? "Entering…" : "Enter the challenge"}</button>
          <Link href="/valentine" className="btn-ghost w-full">Not now</Link>
        </>
      )}
      <Help />
      <Note rose>Entries are free. Winners are chosen by points or by judges, never by a draw.</Note>
    </form>
  );
}

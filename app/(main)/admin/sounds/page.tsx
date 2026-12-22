"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useAdminAuth } from "@/lib/useAdminAuth";
import type { AdminSounds } from "@/lib/sounds-server";
import type { SoundClaim } from "@/lib/original-sounds-server";
import { CLAIM_ASK_LABEL, CLAIM_ROLE_LABEL, CLAIM_STATUS_LABEL } from "@/lib/original-sounds";
import { SONG_STATUS_LABEL, soundPath } from "@/lib/songs";
import ProductOverview from "@/components/admin/ProductOverview";

const btn = "rounded-full border border-rule px-3 py-1 text-xs hover:border-crimson hover:text-crimson disabled:opacity-40";

// Admin → Sounds (lib/sounds-server.ts): artist applications (verify or reject), uploaded songs (listen, approve, reject, take down), and
// the royalty pool: the part of each month's ad revenue split over song plays (Ad share → Compute statements makes the statements).
// Above them, the numbers for Sounds: songs, artists and plays (components/admin/ProductOverview.tsx, v0.236.0).
// Original sounds (lib/original-sounds.ts): the audio of ClockIt-Na videos, credited to whoever posted it first, and the claims on them
// from whoever really owns the audio (move the credit, take it down, or don't uphold it; the claimant gets an email).
type Data = AdminSounds & { claims: SoundClaim[] };
export default function AdminSoundsPage() {
  const { user, loading } = useAdminAuth();
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [pool, setPool] = useState("");
  const call = useCallback(async (body?: Record<string, unknown>) => {
    const token = await user!.getIdToken();
    const res = await fetch("/api/admin/sounds", { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || "Failed");
    return j;
  }, [user]);
  const load = useCallback(() => call().then((j: Data) => { setD(j); setPool(String(j.poolPercent)); }, (e) => setError(e.message)), [call]);
  useEffect(() => { if (user) void load(); }, [user, load]);
  const act = async (tag: string, body: Record<string, unknown>) => {
    setBusy(tag); setError("");
    try { await call(body); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Failed"); } finally { setBusy(""); }
  };
  const why = (verb: string) => (verb === "approved" || verb === "verified" ? "" : prompt("Reason (the artist sees it):") ?? null);

  if (loading || !user) return <p className="p-6 text-sm text-slate">Loading…</p>;
  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="font-display text-3xl text-ink">NotesApp Sounds</h1>
      <p className="mt-1 text-sm text-slate">Verify artists, check their songs before anyone can use them, and set the royalty pool. House songs (the owner&apos;s, built in) need no review. <Link href="/sounds" className="text-crimson underline">See the catalogue</Link></p>
      {error && <p className="mt-3 text-sm text-crimson" role="alert">{error}</p>}
      <ProductOverview user={user} product="sounds" />
      {!d ? <p className="mt-6 text-sm text-slate">Loading…</p> : (
        <>
          <div className="mt-6 rounded-2xl border border-rule bg-card p-4">
            <h2 className="font-display text-xl text-ink">Royalty pool</h2>
            <p className="mt-1 text-sm text-slate">The part of each month&apos;s ad revenue that goes to artists, split by their songs&apos; plays that month. Ad share → Compute statements makes a 🎵 song royalty statement for each artist; review and approve them there like the rest (finance).</p>
            <div className="mt-3 flex items-center gap-2 text-sm">
              <input type="number" min={0} max={50} step={0.5} value={pool} onChange={(e) => setPool(e.target.value)} className="w-24 border border-rule bg-card px-3 py-2" aria-label="Pool percent" /> % of ad revenue
              <button type="button" className={btn} disabled={busy === "pool"} onClick={() => act("pool", { action: "pool", percent: Number(pool) })}>Save</button>
            </div>
          </div>

          <h2 className="mt-8 font-display text-2xl text-ink">Claims on Original sounds <span className="text-base text-slate">{d.claims.filter((c) => c.status === "open").length} open</span></h2>
          <p className="mt-1 text-sm text-slate">From the claim link on every Original sound. Move the credit to the claimant (only if they claimed signed in to NotesApp), take the sound down, or don&apos;t uphold it. They get your answer by email; the creator who posted it first gets a bell.</p>
          {!d.claims.length ? <p className="mt-2 text-sm text-slate">No claims yet.</p> : (
            <ul className="mt-3 space-y-2">
              {d.claims.map((c) => (
                <li key={c.id} className={`rounded-2xl border bg-card p-4 text-sm ${c.status === "open" ? "border-crimson" : "border-rule"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-ink">{CLAIM_ASK_LABEL[c.ask]}</b><span className="text-slate">·</span>
                    <Link href={soundPath(c.soundId)} className="text-crimson">{c.soundTitle} · {c.soundArtist}</Link>
                    <span className="text-xs text-slate">· first posted by @{c.ownerUsername}{c.fromPost ? <> (<Link href={`/clockit?v=${c.fromPost}`} className="underline">video</Link>)</> : null} · {c.createdAt.slice(0, 10)} · {CLAIM_STATUS_LABEL[c.status]}</span>
                  </div>
                  <p className="mt-1 text-ink">{c.name} · <a href={`mailto:${c.email}`} className="text-crimson underline">{c.email}</a> {c.username ? <Link href={`/u/${c.username}`} className="text-crimson">@{c.username}</Link> : <span className="text-xs text-slate">(not signed in)</span>} · <span className="text-slate">{CLAIM_ROLE_LABEL[c.role]}</span></p>
                  {c.links.length > 0 && <ul className="mt-1 text-xs">{c.links.map((l) => <li key={l}><a href={l} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-crimson underline">{l}</a></li>)}</ul>}
                  {c.note && <p className="mt-1 whitespace-pre-line text-slate">{c.note}</p>}
                  {c.decision && <p className="mt-1 text-xs text-slate">Decision: {c.decision}</p>}
                  {c.status === "open" && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={btn} disabled={busy === c.id || !c.uid} title={c.uid ? "" : "They claimed without a NotesApp account"} onClick={() => {
                        const artist = prompt("Artist name to show (the claimant's by default):", c.name); if (artist === null) return;
                        const title = prompt("Title (leave as it is, or the song's real title):", c.soundTitle); if (title === null) return;
                        const royalty = confirm("Should its plays earn a royalty from now on? OK only for a verified owner.");
                        void act(c.id, { action: "claim", id: c.id, decision: "credit", artist, title, royalty, note: prompt("Note to the claimant (optional):") ?? "" });
                      }}>Move the credit</button>
                      <button type="button" className={btn} disabled={busy === c.id} onClick={() => { const n = prompt("Note to the claimant (optional):"); if (n !== null) void act(c.id, { action: "claim", id: c.id, decision: "remove", note: n }); }}>Take the sound down</button>
                      <button type="button" className={btn} disabled={busy === c.id} onClick={() => { const n = prompt("Why it isn't upheld (the claimant sees it):"); if (n !== null) void act(c.id, { action: "claim", id: c.id, decision: "reject", note: n }); }}>Don&apos;t uphold</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          <h2 className="mt-8 font-display text-2xl text-ink">Artists</h2>
          {!d.artists.length ? <p className="mt-2 text-sm text-slate">No applications yet.</p> : (
            <ul className="mt-3 space-y-2">
              {d.artists.map((a) => (
                <li key={a.uid} className="rounded-2xl border border-rule bg-card p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><b className="text-ink">{a.stageName}</b><Link href={`/u/${a.username}`} className="text-crimson">@{a.username}</Link><span className="text-xs text-slate">· {a.status} · applied {a.appliedAt.slice(0, 10)}</span></div>
                  <ul className="mt-1 text-xs">{a.links.map((l) => <li key={l}><a href={l} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-crimson underline">{l}</a></li>)}</ul>
                  {a.about && <p className="mt-1 text-slate">{a.about}</p>}
                  {a.note && <p className="mt-1 text-xs text-slate">Note: {a.note}</p>}
                  <div className="mt-2 flex gap-2">
                    {a.status !== "verified" && <button type="button" className={btn} disabled={busy === a.uid} onClick={() => act(a.uid, { action: "artist", uid: a.uid, status: "verified" })}>Verify</button>}
                    {a.status !== "rejected" && <button type="button" className={btn} disabled={busy === a.uid} onClick={() => { const n = why("rejected"); if (n !== null) void act(a.uid, { action: "artist", uid: a.uid, status: "rejected", note: n }); }}>Reject</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {[{ title: "Artist songs", list: d.songs.filter((s) => !s.original), empty: "No uploads yet." }, { title: "Original sounds (ClockIt-Na)", list: d.songs.filter((s) => s.original).slice(0, 100), empty: "None yet. They're added by themselves when creators post videos with their own sound." }].map((g) => (<div key={g.title}>
          <h2 className="mt-8 font-display text-2xl text-ink">{g.title}</h2>
          {!g.list.length ? <p className="mt-2 text-sm text-slate">{g.empty}</p> : (
            <ul className="mt-3 space-y-2">
              {g.list.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-rule bg-card p-3 text-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.cover ? <img src={s.cover} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <span className="h-14 w-14 rounded-xl bg-field" />}
                  <div className="min-w-0 flex-1">
                    <b className="text-ink">{s.title}</b> <span className="text-slate">· {s.artist} · @{s.ownerUsername}</span>
                    <p className="text-xs text-slate">{SONG_STATUS_LABEL[s.status]} · {Math.floor(s.durationSec / 60)}:{String(s.durationSec % 60).padStart(2, "0")} · added {s.createdAt.slice(0, 10)}{s.note ? ` · ${s.note}` : ""}</p>
                    <audio src={s.src} controls preload="none" className="mt-1 h-8 w-full max-w-sm" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {s.status === "approved" && <Link href={soundPath(s.id)} className={btn}>Page</Link>}
                    {s.status !== "approved" && <button type="button" className={btn} disabled={busy === s.id} onClick={() => act(s.id, { action: "song", id: s.id, status: "approved" })}>Approve</button>}
                    {s.status === "pending" && <button type="button" className={btn} disabled={busy === s.id} onClick={() => { const n = why("rejected"); if (n !== null) void act(s.id, { action: "song", id: s.id, status: "rejected", note: n }); }}>Reject</button>}
                    {s.status === "approved" && <button type="button" className={btn} disabled={busy === s.id} onClick={() => { const n = why("removed"); if (n !== null) void act(s.id, { action: "song", id: s.id, status: "removed", note: n }); }}>Take down</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          </div>))}
        </>
      )}
    </section>
  );
}

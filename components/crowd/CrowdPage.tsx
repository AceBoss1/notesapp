"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CROWD_BEAT_MS, CROWD_GUESTS_MAX, CROWD_MAX, crowdDoor, crowdLink, crowdQuiet, linkList, type CrowdLinks, type CrowdNow } from "@/lib/crowd";
import { sampleNow } from "@/lib/crowd-sample";
import { TUBE_CROWD, tubeCounts, type TubeNow } from "@/lib/crowd-tube";
import type { PromoCard } from "@/lib/crowd-promos";
import { ELECTION_SITE } from "@/lib/election-coverage";
import { electionHref } from "@/lib/election-page";
import { CHAT_SOURCE_LABEL } from "@/lib/live-destinations";
import { CrowdInvite, CrowdPromo } from "./CrowdJoin";
import CrowdPlayer from "./CrowdPlayer";
import TubePlayer from "./TubePlayer";

// The page a big crowd watches (lib/crowd.ts; the sample was approved by the owner on 30 Dec 2026): the video, how many are watching, the
// line and the comments, and always where else the same live is on. When it's full it says so and sends people to those channels; members
// are let in first. Everything here comes from files beside the video, so it keeps going when the app is busy.
const count = (n: number) => n.toLocaleString("en-GB");
const POLL_MS = 10_000;

export async function isMember(): Promise<boolean> {
  const [{ onAuthStateChanged }, { auth }] = await Promise.all([import("firebase/auth"), import("@/lib/firebase")]);
  return new Promise((res) => { const t = setTimeout(() => res(false), 5_000); const off = onAuthStateChanged(auth, (u) => { clearTimeout(t); res(!!u); setTimeout(() => off(), 0); }); });
}

// tube: YouTube's player instead of ours (lib/crowd-tube.ts), with no limit on how many. id is then the live of ours that's on beside it, or
// "" when there's none, and rest what the page shows without one.
// page: shown at the election's own address (components/crowd/ElectionPage.tsx), above: its row of lives when several are on (many).
export type TubeRest = { links: CrowdLinks; promos: PromoCard[]; invite: boolean };
export default function CrowdPage({ id, media, title, poster, sample, page, many, above, tube, rest }: { tube?: TubeNow; rest?: TubeRest; id: string; media: string; title: string; poster: string; sample?: CrowdNow; page?: boolean; many?: boolean; above?: ReactNode }) {
  const [now, setNow] = useState<CrowdNow | null>(sample ?? null);
  const [state, setState] = useState<"loading" | "missing" | "full" | "in">(sample || tube ? "in" : "loading");
  const [playing, setPlaying] = useState(false); // YouTube's player is
  const [refused, setRefused] = useState(false); // YouTube won't show this video here
  const tubeRef = useRef(tube);
  tubeRef.current = tube;
  useEffect(() => setRefused(false), [tube?.id]);
  const [quiet, setQuiet] = useState(false);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState("");
  const inside = useRef(!!tube); // YouTube's player has room for everyone
  const member = useRef<boolean | null>(null);
  const nowRef = useRef<CrowdNow | null>(null);
  const direct = useRef(true); // read the file beside the video; the app's own copy once that didn't work

  const read = useCallback(async (): Promise<CrowdNow | null> => {
    if (sample) return sampleNow(new URLSearchParams(window.location.search).has("full"));
    if (direct.current && media) {
      try {
        const r = await fetch(`${media}/live/${encodeURIComponent(id)}/now.json`);
        if (r.ok) return (await r.json()) as CrowdNow;
        if (r.status !== 404) direct.current = false;
      } catch { direct.current = false; }
    }
    const r = await fetch(`/api/lives/crowd?id=${encodeURIComponent(id)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error();
    return (await r.json()) as CrowdNow;
  }, [id, media, sample]);

  const look = useCallback(async () => {
    if (!id) return;
    try {
      const n = await read();
      if (!n) { if (!nowRef.current && !tubeRef.current) setState("missing"); return; }
      nowRef.current = n; setNow(n); setQuiet(crowdQuiet(n));
      if (inside.current) return;
      // Only a nearly full live needs to know who has an account, so the sign-in code isn't even loaded before then.
      if (n.status === "live" && n.watching >= CROWD_GUESTS_MAX && member.current === null) member.current = await isMember().catch(() => false);
      const door = crowdDoor(n, member.current === true);
      if (door === "in") inside.current = true;
      setState(door === "full" ? "full" : "in");
    } catch {
      if (nowRef.current) setQuiet(crowdQuiet(nowRef.current)); // keep what's on screen
      else if (!tubeRef.current) setState((s) => (s === "loading" ? "missing" : s));
    }
  }, [id, read]);
  useEffect(() => {
    let dead = false, t = 0;
    const loop = async () => { if (document.visibilityState === "visible" || !nowRef.current) await look(); if (!dead) t = window.setTimeout(loop, (tubeRef.current && tubeRef.current.s > 100 ? 3 : 1) * POLL_MS + Math.random() * 4_000); }; // a crowd of hundreds of thousands reads less often
    void loop();
    return () => { dead = true; window.clearTimeout(t); };
  }, [look]);

  // "Still watching": one page in `sample` says so once a minute, and stands for that many.
  const live = state === "in" && !!id && now?.status === "live";
  useEffect(() => {
    if (!live || sample || tubeRef.current) return;
    const beat = () => {
      const k = nowRef.current?.sample ?? 1;
      if (Math.random() * k < 1) void fetch("/api/lives/crowd", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, sample: k }), keepalive: true }).catch(() => {});
    };
    beat();
    const t = window.setInterval(beat, CROWD_BEAT_MS);
    return () => window.clearInterval(t);
  }, [live, id, sample]);
  // The same on YouTube's player, only while it plays. A big crowd's first word is spread over a minute.
  useEffect(() => {
    if (!playing || sample) return;
    const beat = () => {
      const k = tubeRef.current?.s ?? 1;
      if (Math.random() * k < 1) void fetch("/api/lives/crowd", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: TUBE_CROWD, sample: k }), keepalive: true }).catch(() => {});
    };
    let t = 0;
    const first = window.setTimeout(() => { beat(); t = window.setInterval(beat, CROWD_BEAT_MS); }, (tubeRef.current?.s ?? 1) > 1 ? Math.random() * CROWD_BEAT_MS : 1_000);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [playing, sample]);

  // Commenting and joining the line happen in the live itself, which needs an account.
  const goIn = async () => {
    if (sample) { setNote("On a real live this takes you into the live."); return; }
    const to = `/live/${encodeURIComponent(id)}?in=1`; // in=1: straight into the live, never back here (components/lives/LiveFeed.tsx)
    window.location.href = (await isMember().catch(() => false)) ? to : `/signup?next=${encodeURIComponent(`${to}&from=guest`)}`;
  };
  const share = async () => {
    const url = page ? `${ELECTION_SITE}${electionHref(many ? id : undefined)}` : crowdLink(ELECTION_SITE, id);
    try {
      if (navigator.share) await navigator.share({ title: now?.title || "Live on #NotesApp", text: `${now?.title || "Live now"} ${now?.tag ?? ""}`.trim(), url });
      else { await navigator.clipboard.writeText(url); setNote("Link copied."); }
    } catch { /* closed */ }
  };
  const again = async () => { setChecking(true); await look(); setChecking(false); setNote(inside.current ? "" : "Still full. Try again in a minute."); };

  const heading = now?.title || title || "Live on NotesApp";
  const links = now?.links ?? rest?.links, promos = now?.promos ?? rest?.promos ?? [];
  const counts = tube ? tubeCounts(tube) : null, ours = !tube || (refused && live && !!media); // which player
  const elsewhere = linkList(links).filter((l) => !tube || l.kind !== "youtube");
  const pill = "rounded-full px-5 py-2.5 font-ui text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
  const profile = now?.host.username ? `/u/${now.host.username}` : "/lives";
  return (
    <div className="min-h-[100dvh] bg-[#1A1210] text-white" style={{ backgroundImage: "radial-gradient(120% 24rem at 50% 0, #5c0820, transparent)" }} data-crowd={state}>
      <main className="mx-auto max-w-5xl px-5 pb-12 pt-7 sm:px-8">
        <p className="font-ui text-xs font-medium tracking-[0.18em] text-white/70"><a href="/" className="hover:underline">#NOTESAPP</a> LIVE</p>
        {above && <div className="mt-4">{above}</div>}
        {state === "full" ? (
          <section className="mx-auto max-w-xl pt-6" data-crowd-full>
            <h1 className="font-display text-4xl leading-tight">NotesApp is full right now</h1>
            <p className="mt-2 text-lg text-white/85">{count(CROWD_MAX)} people are watching here. The same live is on our other channels.</p>
            <Channels links={links} />
            <button type="button" onClick={() => void again()} disabled={checking} className="mt-7 w-full rounded-full bg-white py-3.5 font-ui font-bold text-[#1A1210] disabled:opacity-60">{checking ? "Checking…" : "Try NotesApp again"}</button>
            <p className="mt-4 text-center text-sm text-white/70" role="status">{note || "Members get in first when a place opens"}</p>
            {now?.invite && <CrowdInvite id={id} page={page} full member={isMember} now={!!sample} />}
            <CrowdPromo cards={now?.promos ?? []} />
          </section>
        ) : state === "missing" ? (
          <section className="mx-auto max-w-xl pt-6">
            <h1 className="font-display text-4xl leading-tight">{title || "This live isn't on"}</h1>
            <p className="mt-2 text-white/85">It hasn&apos;t started, or it has ended.</p>
            <a href="/lives" className={`${pill} mt-6 inline-block bg-white text-[#1A1210]`}>See who&apos;s live now</a>
          </section>
        ) : (
          <>
            <h1 className="mt-1 break-words font-display text-3xl leading-tight sm:text-4xl">{heading}</h1>
            {now?.tag && <p className="mt-1 font-ui text-sm font-semibold text-[#FFB9C8]">{now.tag}</p>}
            <div className="mt-5 gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_19rem]">
              <div className="min-w-0">
                {tube && !ours ? (refused ? (
                  <div className="flex aspect-video flex-col items-center justify-center bg-black/50 px-6 text-center">
                    <p className="font-ui text-lg font-semibold">This live plays on YouTube only</p>
                    <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(tube.id)}`} target="_blank" rel="noopener" className={`${pill} mt-4 bg-white text-[#1A1210]`}>Watch on YouTube</a>
                  </div>
                ) : <TubePlayer id={tube.id} title={heading} onPlaying={setPlaying} onRefused={() => setRefused(true)} sample={!!sample} />) : now?.status === "ended" ? (
                  <div className="flex aspect-video flex-col items-center justify-center rounded-2xl bg-black/50 px-6 text-center">
                    <p className="font-display text-2xl">This live has ended</p>
                    <a href={profile} className={`${pill} mt-4 bg-white text-[#1A1210]`}>See what&apos;s next</a>
                  </div>
                ) : <CrowdPlayer src={sample || !media ? "" : `${media}/live/${encodeURIComponent(id)}`} poster={now?.poster || poster} title={heading} ready={state === "in"} quiet={quiet} low={!!now?.low} />}
                {live && !tube && <p className="mt-3 text-white/70">{count(now.watching)} watching here</p>}
                {counts && (counts.ours !== null || counts.youtube !== null) && (
                  <div className="mt-3 text-white/80" data-tube-counts>
                    <p className="flex flex-wrap gap-x-5">{counts.ours !== null && <span><b className="font-ui text-lg text-white">{count(counts.ours)}</b> watching on NotesApp</span>}{counts.youtube !== null && <span><b className="font-ui text-lg text-white">{count(counts.youtube)}</b> on YouTube</span>}</p>
                    {counts.ours !== null && counts.youtube !== null && <p className="text-sm text-white/65">NotesApp&apos;s number is our own count, not YouTube&apos;s.</p>}
                  </div>
                )}
                {quiet && ours && <p className="mt-3 rounded-xl bg-white/10 px-4 py-3 text-sm" role="status">The picture here has stopped for a moment. It comes back by itself, and the same live is on our other channels.</p>}
                {(live || tube) && (
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    {live && <button type="button" onClick={() => void goIn()} className={`${pill} bg-white text-[#1A1210]`}>{now.callIn ? "Ask to join the line" : "Join the live"}</button>}
                    <button type="button" onClick={() => void share()} className={`${pill} bg-white/15`}>Share</button>
                  </div>
                )}
                {note && <p className="mt-2 text-sm text-white/80" role="status">{note}</p>}
                {(live ? now.invite : !!tube && rest?.invite) && <CrowdInvite id={id} page={page} member={isMember} now={!!sample} />}
                {(now || tube) && <CrowdPromo cards={promos} />}
                {(tube || now?.status !== "ended") && elsewhere.length > 0 && (
                  <nav aria-label="Where else to watch" className="mt-6">
                    <p className="text-sm text-white/70">Also live on</p>
                    <div className="mt-2 flex flex-wrap gap-2">{elsewhere.map((l) => <a key={l.kind} href={l.url} target="_blank" rel="noopener noreferrer" className="rounded-full border border-white/25 px-4 py-2 font-ui text-sm font-semibold hover:bg-white/10">{l.name}</a>)}</div>
                  </nav>
                )}
              </div>
              {live && (
                <section className="mt-6 self-start rounded-2xl bg-white/10 p-4 lg:mt-0" aria-label="Comments">
                  <div className="flex items-baseline justify-between gap-3"><h2 className="font-ui font-bold">Comments</h2><button type="button" onClick={() => void goIn()} className="text-sm text-white/80 underline">Add yours</button></div>
                  {now.pinned && <p className="mt-3 rounded-lg bg-white/10 px-3 py-2 text-sm"><b>Pinned</b> {now.pinned}</p>}
                  <ul className="mt-2 max-h-[28rem] divide-y divide-white/15 overflow-y-auto">
                    {!now.chat.length && <li className="py-3 text-sm text-white/70">No comments yet.</li>}
                    {[...now.chat].reverse().map((c) => <li key={c.id} className="break-words py-3"><b>{c.name}</b>{c.src && <span className="text-sm text-white/70"> on {CHAT_SOURCE_LABEL[c.src].replace("#", "")}</span>}<br />{c.text}</li>)}
                  </ul>
                </section>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Channels({ links }: { links: CrowdLinks | undefined }) {
  return (
    <nav aria-label="Where else to watch" className="mt-7 space-y-3">
      {linkList(links).map((l) => (
        <a key={l.kind} href={l.url} className="flex items-center justify-between rounded-2xl bg-white/15 px-5 py-4 font-ui text-lg font-semibold hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
          Watch on {l.name}<span aria-hidden>›</span>
        </a>
      ))}
    </nav>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { linkList } from "@/lib/crowd";
import { ELECTION_TAG } from "@/lib/election-coverage";
import { ELECTION_TITLE, chosenLive, livesNow, pageSays, votes, type ElectionPageInfo, type OnLive, type OnNow } from "@/lib/election-page";
import { CrowdInvite, CrowdPromo } from "./CrowdJoin";
import CrowdPage, { isMember } from "./CrowdPage";

// /NigeriaDecides2027 (lib/election-page.ts): the live that's on, or when the next one is. The page asks for the list of lives every few
// seconds, so the next live starts here by itself, and someone watching one that ends is taken to the one that's still on. When Admin has
// the crowd on YouTube's player (lib/crowd-tube.ts) the page shows that, whichever of our lives is on beside it.
const POLL_MS = 10_000;
export default function ElectionPage({ info, media, at, sample }: { info: ElectionPageInfo; media: string; at: number; sample?: OnNow }) {
  const [on, setOn] = useState<OnNow | null>(sample ?? null);
  const [asked, setAsked] = useState<string | null>(null);
  const [now, setNow] = useState(at);
  const watching = useRef<string | null>(null);
  const direct = useRef(true);

  const look = useCallback(async () => {
    if (sample) return;
    setNow(Date.now());
    if (direct.current && media) {
      try { const r = await fetch(`${media}/live/on.json`); if (r.ok) { setOn((await r.json()) as OnNow); return; } direct.current = false; } catch { direct.current = false; }
    }
    try { const r = await fetch("/api/lives/crowd?on=1"); if (r.ok) setOn((await r.json()) as OnNow); } catch { /* keep what's on screen */ }
  }, [media, sample]);
  const yt = on ? on.yt : info.yt;
  const big = useRef(false);
  big.current = !!yt && yt.s > 100;
  useEffect(() => {
    setAsked(new URLSearchParams(window.location.search).get("live"));
    let dead = false, t = 0;
    const loop = async () => { if (document.visibilityState === "visible") await look(); if (!dead) t = window.setTimeout(loop, (big.current ? 3 : 1) * POLL_MS + Math.random() * 4_000); };
    void loop();
    return () => { dead = true; window.clearTimeout(t); };
  }, [look]);

  const lives = livesNow(on, sample ? Date.parse(sample.at) : now);
  const live = chosenLive(lives, asked, watching.current);
  useEffect(() => { watching.current = live?.id ?? null; }, [live?.id]);
  const choose = (l: OnLive) => { setAsked(l.id); window.history.replaceState(null, "", `${window.location.pathname}?live=${encodeURIComponent(l.id)}`); };
  if (yt) {
    return <CrowdPage key="tube" id={live?.id ?? ""} media={media} title={live?.title ?? ELECTION_TITLE} poster="" page tube={yt} rest={{ links: info.links, promos: info.promos, invite: info.invite }} />;
  }
  if (live) {
    return (
      <CrowdPage key={live.id} id={live.id} media={media} title={live.title} poster="" page many={lives.length > 1}
        above={lives.length > 1 ? (
          <nav aria-label="Lives on now" className="mb-5 flex gap-2 overflow-x-auto pb-1">
            {lives.map((l) => <button key={l.id} type="button" onClick={() => choose(l)} aria-pressed={l.id === live.id} className={`max-w-[16rem] shrink-0 truncate rounded-full px-4 py-2 font-ui text-sm font-semibold ${l.id === live.id ? "bg-white text-[#1A1210]" : "bg-white/15"}`}>{l.title}</button>)}
          </nav>
        ) : null} />
    );
  }

  const says = pageSays(info.dates, on?.last, now);
  const others = linkList(info.links);
  return (
    <div className="min-h-[100dvh] bg-[#1A1210] text-white" style={{ backgroundImage: "radial-gradient(120% 24rem at 50% 0, #5c0820, transparent)" }} data-election-page={says.phase}>
      <main className="mx-auto max-w-2xl px-5 pb-12 pt-7 sm:px-8">
        <p className="font-ui text-xs font-medium tracking-[0.18em] text-white/70"><a href="/" className="hover:underline">#NOTESAPP</a> LIVE</p>
        <h1 className="mt-1 font-display text-4xl leading-tight">{ELECTION_TITLE}</h1>
        <p className="mt-1 font-ui text-sm font-semibold text-[#FFB9C8]">{ELECTION_TAG}</p>
        <div className="mt-5 flex aspect-video items-center justify-center rounded-2xl bg-gradient-to-br from-[#5f1930] to-[#240c12] px-8 text-center">
          <p className="max-w-md font-ui text-xl font-semibold leading-snug" role="status">{says.text}</p>
        </div>
        {others.length > 0 && says.phase !== "after" && (
          <nav aria-label="Our other channels" className="mt-5">
            <p className="text-sm text-white/70">{says.phase === "break" ? "Also live on" : "Follow us on"}</p>
            <div className="mt-2 flex flex-wrap gap-2">{others.map((l) => <a key={l.kind} href={l.url} target="_blank" rel="noopener noreferrer" className="rounded-full border border-white/25 px-4 py-2 font-ui text-sm font-semibold hover:bg-white/10">{l.name}</a>)}</div>
          </nav>
        )}
        <ul className="mt-6 divide-y divide-white/15 border-y border-white/15" aria-label="The votes">
          {votes(info.dates, now).map((v) => (
            <li key={v.name + v.month} className="flex gap-4 py-3.5">
              <p className="w-12 shrink-0 text-center font-ui text-xl font-bold leading-tight">{v.day}<span className="block text-xs uppercase text-[#FFB9C8]">{v.month}</span></p>
              <div className="min-w-0"><p className="break-words font-ui font-semibold">{v.name}</p>
                {v.state === "done" && info.again ? <a href={info.again} className="text-sm font-semibold text-[#FFB9C8] underline underline-offset-2">Watch it again</a> : v.state !== "done" && <p className="text-sm text-white/70">{v.state === "now" ? "On now" : "Live for as long as it takes"}</p>}
              </div>
            </li>
          ))}
        </ul>
        {says.phase === "after" ? <a href="/lives" className="mt-7 block rounded-full bg-white py-3.5 text-center font-ui font-bold text-[#1A1210]">See who&apos;s live now</a> : info.invite && says.phase !== "break" && <CrowdInvite id="" kind="hear" member={isMember} now={!!sample} />}
        <CrowdPromo cards={info.promos} each />
      </main>
    </div>
  );
}

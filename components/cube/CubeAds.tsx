"use client";

import { useEffect, useRef, useState } from "react";
import { cubeApi } from "@/lib/cube/client";
import { HEADS_UP_TEXT, NO_ADS, ON_AIR_TEXT, dueBreak, pickAd, upcomingBreak, type CubeAd, type CubeAdPlan } from "@/lib/cube/ads";
import type { CubeVideoView } from "@/lib/cube/types";
import { loadSdk, type PlayerControl } from "./CubePlayer";
import { myShownPlace } from "@/lib/promo-place";
import { CubeIcon } from "./icons";

// NotesCube's sponsored breaks, drawn over the player (Adams, 17 Dec 2026: "smart ads like YouTube type ads that prompts text "sponsored
// ads coming up" just before the ads... and "sponsored ads... we'll be right back" while the ad is playing"). lib/cube/ads.ts says how a
// break goes; GET /api/cube/ads?video=… says when this video's breaks are and which adverts they can show (none for a child profile, a
// video made for kids or the creator's own video). Needs the player's controls (Stream's SDK): without them there are no breaks at all,
// never an advert the viewer can't get past. Impressions and clicks are counted like every advert (/api/ads/track, spot "cube").
type Phase = { kind: "idle" } | { kind: "soon"; at: number; left: number } | { kind: "ad"; ad: CubeAd; at: number };

// The video is named too, so the break counts on it for its creator's and admins' analytics (lib/ad-earnings.ts).
function track(adId: string, event: "impression" | "click", videoId: string) {
  try { navigator.sendBeacon?.("/api/ads/track", new Blob([JSON.stringify({ adId, event, place: myShownPlace(), placement: "cube", item: { kind: "cube", id: videoId } })], { type: "application/json" })); } catch { /* never breaks the player */ }
}

export default function CubeAds({ video, control, mine }: { video: CubeVideoView; control: PlayerControl | null; mine: boolean }) {
  const [plan, setPlan] = useState<CubeAdPlan>(NO_ADS);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const played = useRef(new Set<number>());
  const last = useRef<string | undefined>(undefined);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    played.current = new Set(); setPhase({ kind: "idle" }); setPlan(NO_ADS);
    if (mine || video.status !== "ready" || video.madeForKids) return;
    let live = true;
    cubeApi<CubeAdPlan>(`/api/cube/ads?video=${encodeURIComponent(video.id)}`).then((p) => { if (live && p && Array.isArray(p.breaks) && Array.isArray(p.ads)) setPlan(p); }).catch(() => undefined);
    return () => { live = false; };
  }, [video.id, video.status, video.madeForKids, mine]);

  const on = !!control && plan.ads.length > 0 && plan.breaks.length > 0;

  // Starts the break at `at`: only now does the video pause, as the advert comes up (and it leaves full screen, where nothing of the
  // page shows). Every break up to here counts as played (a jump forward past several plays only one), and an advert is chosen by
  // weight, not the same one twice in a row.
  const startBreak = (at: number) => {
    if (!control) return;
    for (const t of plan.breaks) if (t <= at) played.current.add(t);
    const ad = pickAd(plan.ads, Math.random(), last.current);
    if (!ad) return;
    last.current = ad.id;
    control.pause();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    setPhase({ kind: "ad", ad, at });
    track(ad.id, "impression", video.id);
  };

  // Before the video (Adams, 19 Dec 2026: "Video can be playing while sponsored ads coming soon appears as overlay... video only pauses
  // once the ad is up and continues immediately ad goes off or is skipped"): the first play starts the countdown in the corner while the
  // video keeps playing, then the advert pauses it.
  useEffect(() => {
    if (!on || !control || !plan.breaks.includes(0)) return;
    const off = control.on("play", () => {
      if (played.current.has(0) || phaseRef.current.kind !== "idle") return;
      played.current.add(0);
      setPhase({ kind: "soon", at: 0, left: plan.headsUpSec });
    });
    return off;
  }, [on, control, plan]);

  // During the video: twice a second, while it plays, look for the next break. A few seconds before it "Sponsored ads coming up" counts
  // down over the corner of the video (it keeps playing); at the break the advert starts.
  useEffect(() => {
    if (!on || !control) return;
    const t = setInterval(() => {
      const ph = phaseRef.current;
      if (ph.kind === "ad" || (ph.kind === "soon" && ph.at === 0) || control.paused()) return;
      const now = control.time();
      const due = dueBreak(plan.breaks.filter((b) => b > 0), now, played.current);
      if (due !== null) { startBreak(due); return; }
      const next = upcomingBreak(plan.breaks.filter((b) => b > 0), now, played.current);
      if (next !== null && next - now <= plan.headsUpSec) setPhase({ kind: "soon", at: next, left: Math.max(1, Math.ceil(next - now)) });
      else if (ph.kind === "soon") setPhase({ kind: "idle" });
    }, 500);
    return () => clearInterval(t);
    // startBreak reads the latest plan and control through this effect's own run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, control, plan]);

  // The countdown before the video counts the seconds the video plays (a pause holds it); the one during the video follows the video's
  // own time, above.
  useEffect(() => {
    if (phase.kind !== "soon" || phase.at !== 0) return;
    if (phase.left <= 0) { startBreak(0); return; }
    const t = setTimeout(() => setPhase((p) => (p.kind === "soon" && p.at === 0 ? (control?.paused() ? { ...p } : { ...p, left: p.left - 1 }) : p)), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  if (!on) return null;
  const done = () => { setPhase({ kind: "idle" }); control?.play(); };

  // "Sponsored ads coming up" counts down over the corner of the playing video, before it and during it alike; taps go through to the
  // player.
  if (phase.kind === "soon") {
    return (
      <div className="pointer-events-none absolute bottom-14 right-3 z-10 flex items-center gap-2 rounded-lg bg-black/40 px-3 py-2 text-[13px] font-semibold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.7)]" role="status" aria-live="polite">
        <CubeIcon name="megaphone" size={16} /> {HEADS_UP_TEXT} <span className="tabular-nums text-[#e8c77d]">{Math.max(1, phase.left)}</span>
      </div>
    );
  }
  if (phase.kind === "ad") return <AdBreak key={`${phase.at}-${phase.ad.id}`} ad={phase.ad} plan={plan} videoId={video.id} onDone={done} />;
  return null;
}

// The words over the video sit on see-through boxes, half as dark as before (Adams, 19 Dec 2026: "the black transparency behind the duration
// of video, sponsor ads text are too dark... make every text overlay lighter by half so it doesn't cover the video"); a soft shadow keeps
// the words readable on a bright picture.
// The advert itself, over the paused video: "Sponsored ads... we'll be right back", the advertiser, Skip once it's allowed, and the
// video carries on when the advert ends. A video advert starts muted (browsers only play sound after a tap): "Tap for sound" turns it on.
function AdBreak({ ad, plan, videoId, onDone }: { ad: CubeAd; plan: CubeAdPlan; videoId: string; onDone: () => void }) {
  const length = ad.video ? Math.max(1, ad.videoSec ?? 15) : plan.pictureSec;
  const [left, setLeft] = useState(length);
  const [skipIn, setSkipIn] = useState(plan.skipAfterSec);
  const [muted, setMuted] = useState(true);
  const frame = useRef<HTMLIFrameElement>(null);
  const player = useRef<{ muted?: boolean } | null>(null);
  const finish = useRef(onDone);
  finish.current = onDone;

  useEffect(() => {
    const t = setInterval(() => { setLeft((n) => n - 1); setSkipIn((n) => Math.max(0, n - 1)); }, 1000);
    return () => clearInterval(t);
  }, []);
  // A picture advert ends on its own; a video advert when it ends (or a few seconds after its length, if the SDK never says).
  useEffect(() => { if (left <= (ad.video ? -3 : 0)) finish.current(); }, [left, ad.video]);
  useEffect(() => {
    if (!ad.video || !frame.current) return;
    let live = true;
    let p: { muted?: boolean; addEventListener: (e: string, f: () => void) => void; removeEventListener: (e: string, f: () => void) => void } | null = null;
    const end = () => finish.current();
    loadSdk().then((Stream) => {
      if (!live || !frame.current) return;
      p = Stream(frame.current) as unknown as typeof p;
      player.current = p;
      p!.addEventListener("ended", end);
    }).catch(() => undefined);
    return () => { live = false; if (p) p.removeEventListener("ended", end); };
  }, [ad.video]);

  const external = /^https:/i.test(ad.href);
  const src = ad.video ? `${ad.video}?${new URLSearchParams({ autoplay: "true", muted: "true", controls: "false", preload: "auto", letterboxColor: "black" })}` : "";
  return (
    <div className="absolute inset-0 z-10 bg-black text-white" role="region" aria-label="Sponsored ad">
      {ad.video ? (
        <iframe ref={frame} src={src} title={`Sponsored: ${ad.title}`} className="absolute inset-0 h-full w-full border-0" allow="autoplay; encrypted-media" />
      ) : ad.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={ad.image} alt={ad.title} className="absolute inset-0 h-full w-full object-contain" />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
          <p className="text-[22px] font-bold">{ad.title}</p>
          {ad.text && <p className="max-w-md text-[14px] text-[#d6d6d6]">{ad.text}</p>}
        </div>
      )}
      <p className="absolute left-3 top-3 rounded-md bg-black/40 px-2.5 py-1.5 text-[13px] font-semibold [text-shadow:0_1px_2px_rgba(0,0,0,0.7)]" aria-live="polite">{ON_AIR_TEXT}</p>
      {ad.video && muted && (
        <button type="button" onClick={() => { if (player.current) player.current.muted = false; setMuted(false); }}
          className="cube-focus absolute right-3 top-3 rounded-md bg-black/40 px-2.5 py-1.5 text-[13px] font-semibold [text-shadow:0_1px_2px_rgba(0,0,0,0.7)]">Tap for sound</button>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/45 to-transparent p-3">
        <a href={ad.href} target={external ? "_blank" : undefined} rel={external ? "sponsored noopener noreferrer" : "sponsored"} onClick={() => track(ad.id, "click", videoId)}
          className="cube-focus min-w-0 rounded-md bg-[#d4a64a]/50 px-3 py-2 text-[13px] font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">
          <span className="block max-w-[50vw] truncate sm:max-w-[320px]">{ad.title}</span>
          <span className="block text-[11px] font-semibold text-white/90">Visit advertiser · Sponsored: NotesApp Ads</span>
        </a>
        {skipIn > 0
          ? <span className="rounded-md bg-black/40 px-3 py-2 text-[13px] tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.7)]">Skip in {skipIn}</span>
          : <button type="button" onClick={() => finish.current()} className="cube-focus rounded-md bg-black/40 px-3 py-2 text-[13px] font-semibold ring-1 ring-white/40 [text-shadow:0_1px_2px_rgba(0,0,0,0.7)]">Skip ad ▸</button>}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20" aria-hidden="true"><div className="h-full bg-[#d4a64a] transition-[width] duration-1000 ease-linear" style={{ width: `${Math.min(100, Math.max(0, ((length - left) / length) * 100))}%` }} /></div>
    </div>
  );
}

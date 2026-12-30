"use client";

import { useEffect, useRef, useState } from "react";
import { SAVER_TEXT } from "@/lib/picture-size";
import { FullIcon, useFullscreen } from "@/components/video/ScreenModes";

// The crowd page's player. Nothing loads until Play, so opening the page costs no data. "Best for my connection" lets the player choose the
// size as the network changes, from 480p up; 720p and 480p stay on that size (owner, 30 Dec 2026: "give a choice of view"); Save data is the smallest picture; Sound only is for a weak signal. Browsers that play HLS by
// themselves (iPhone, Safari) do; the rest use hls.js, loaded with the first Play. After a break it tries again by itself.
const CHOICES = [["master", "Best for my connection"], ["high", "720p · 0.7 GB an hour"], ["mid", "480p · 0.3 GB an hour"], ["low", "Save data"], ["sound", "Sound only"]] as const;
type Choice = (typeof CHOICES)[number][0];

export default function CrowdPlayer({ src, poster, title, ready, quiet, low }: { src: string; poster: string; title: string; ready: boolean; quiet: boolean; low?: boolean }) {
  const video = useRef<HTMLVideoElement>(null), box = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [choice, setChoice] = useState<Choice>("master");
  const [trouble, setTrouble] = useState("");
  const [round, setRound] = useState(0);
  const full = useFullscreen(box, () => video.current);

  useEffect(() => {
    const v = video.current;
    if (!on || !src || !v) return;
    let over = false, destroy = () => {}, retry = 0;
    const url = `${src}/${choice}.m3u8`;
    const again = () => { if (over) return; setTrouble("Reconnecting…"); window.clearTimeout(retry); retry = window.setTimeout(() => setRound((r) => r + 1), 4_000 + Math.random() * 4_000); };
    const play = () => v.play().catch(() => { v.muted = true; setMuted(true); return v.play().catch(() => setPaused(true)); });
    const fine = () => setTrouble("");
    v.addEventListener("playing", fine);
    void (async () => {
      // hls.js first where it can run: it keeps close to live and chooses the size better than a phone's own player outside Apple's.
      const { default: Hls } = await import("hls.js").catch(() => ({ default: null }));
      if (over) return;
      const own = v.canPlayType("application/vnd.apple.mpegurl");
      if (Hls?.isSupported() && !(own && /^((?!chrome|android).)*safari/i.test(navigator.userAgent))) {
        const h = new Hls({ liveSyncDurationCount: 3, liveMaxLatencyDurationCount: 7, maxBufferLength: 20, backBufferLength: 20, startLevel: 0 });
        h.on(Hls.Events.ERROR, (_e, d) => { if (!d.fatal) return; if (d.type === Hls.ErrorTypes.MEDIA_ERROR) h.recoverMediaError(); else { h.destroy(); again(); } });
        h.on(Hls.Events.MANIFEST_PARSED, () => void play());
        h.loadSource(url); h.attachMedia(v);
        destroy = () => h.destroy();
      } else if (own) {
        v.src = url; v.addEventListener("error", again); void play();
        destroy = () => { v.removeEventListener("error", again); v.removeAttribute("src"); v.load(); };
      } else setTrouble("This browser can't play the live. Try Chrome or Safari, or one of our other channels below.");
    })();
    return () => { over = true; window.clearTimeout(retry); v.removeEventListener("playing", fine); destroy(); };
  }, [on, src, choice, round]);

  const toggle = () => { const v = video.current; if (!v) return; if (v.paused) void v.play().catch(() => {}); else v.pause(); };
  const small = "flex h-10 items-center justify-center rounded-full bg-black/55 px-3 font-ui text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white";
  return (
    <div>
      <div ref={box} className="group relative aspect-video overflow-hidden rounded-2xl bg-gradient-to-br from-[#5f1930] to-[#240c12]" data-crowd-player>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {poster && (!on || choice === "sound") && <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />}
        <video ref={video} playsInline className={`absolute inset-0 h-full w-full ${on && choice !== "sound" ? "" : "opacity-0"}`} aria-label={title} muted={muted} onPause={() => setPaused(true)} onPlay={() => setPaused(false)} onVolumeChange={(e) => setMuted(e.currentTarget.muted)} />
        <span className="absolute left-3 top-3 rounded-full bg-[#E5343F] px-3 py-1 font-ui text-sm font-extrabold sm:left-4 sm:top-4">LIVE</span>
        <span className="absolute bottom-3 right-3 rounded-full bg-black/65 px-3 py-1 text-xs font-medium sm:bottom-4 sm:right-4 sm:text-sm">Powered by Media Studio PRO by NotesApp</span>
        {!on ? (
          <button type="button" disabled={!ready} onClick={() => setOn(true)} aria-label={`Play ${title}`} className="absolute inset-0 flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white disabled:opacity-60">
            <svg viewBox="0 0 24 24" className="h-16 w-16 sm:h-20 sm:w-20" fill="currentColor" aria-hidden><path d="M5 2.5v19l16-9.5z" /></svg>
          </button>
        ) : (trouble || quiet || choice === "sound") && <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-8 text-center font-ui font-semibold" role="status">{quiet ? "Back in a moment" : trouble || "Sound only"}</p>}
        {on && muted && <button type="button" onClick={() => { setMuted(false); if (video.current) video.current.muted = false; }} className={`${small} absolute left-1/2 top-3 -translate-x-1/2 bg-white text-[#1A1210]`}>Tap for sound</button>}
      </div>
      {on && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={toggle} className={`${small} bg-white/15`}>{paused ? "Play" : "Pause"}</button>
          <button type="button" onClick={() => { const v = video.current; if (v) { v.muted = !v.muted; setMuted(v.muted); } }} aria-pressed={muted} className={`${small} bg-white/15`}>{muted ? "Sound on" : "Mute"}</button>
          {full.supported && <button type="button" onClick={full.toggle} aria-label="Full screen" className={`${small} w-10 bg-white/15 px-0`}><FullIcon on={full.on} /></button>}
          <label className="ml-auto text-sm text-white/80"><span className="sr-only">Picture</span>
            <select value={choice} onChange={(e) => { setTrouble(""); setChoice(e.target.value as Choice); }} className="h-10 rounded-full border-0 bg-white/15 px-3 font-ui text-sm font-semibold text-white [&>option]:text-black">{CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
        </div>
      )}
      {on && low && (choice === "high" || choice === "master") && <p className="mt-2 text-sm text-white/80" role="status">{SAVER_TEXT}</p>}
    </div>
  );
}

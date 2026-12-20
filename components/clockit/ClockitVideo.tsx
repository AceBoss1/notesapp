"use client";

import { useEffect, useRef, useState } from "react";
import { streamPosterUrl } from "@/lib/screen-modes";

// One ClockIt-Na video: Cloudflare Stream's own player (adaptive quality on slow networks, the NotesApp mark already in the frames), with
// no controls of its own. Stream's small player SDK (the one components/cube/CubePlayer.tsx loads) lets the feed play it when it fills
// the screen, pause it when it leaves, follow its progress and hear when it ends, so the next video can come up. If the SDK is blocked
// the video still plays (autoplay, muted), and its end is taken from its length.
type StreamPlayer = {
  currentTime: number; duration: number; muted: boolean; paused: boolean;
  play: () => Promise<void> | void; pause: () => void;
  addEventListener: (ev: string, fn: () => void) => void; removeEventListener: (ev: string, fn: () => void) => void;
};
type StreamFn = (frame: HTMLIFrameElement) => StreamPlayer;
let sdk: Promise<StreamFn> | null = null;
function loadSdk(): Promise<StreamFn> {
  sdk ??= new Promise((resolve, reject) => {
    const w = window as unknown as { Stream?: StreamFn };
    if (w.Stream) return resolve(w.Stream);
    const s = document.createElement("script");
    s.src = "https://embed.cloudflarestream.com/embed/sdk.latest.js";
    s.async = true;
    s.onload = () => (w.Stream ? resolve(w.Stream) : reject(new Error("no Stream SDK")));
    s.onerror = () => { sdk = null; reject(new Error("Stream SDK didn't load")); };
    document.head.appendChild(s);
  });
  return sdk;
}

// Where a ClockIt's subtitles sit (components/moments/CaptionOverlay.tsx): between the left edge and the feed's rail on the right, and
// above the name and caption at the bottom. The studio's check screen uses the same place.
export const subtitleBox = (place: "middle" | "lower" | "top") =>
  `left-[6%] right-[20%] ${place === "middle" ? "top-1/2 -translate-y-1/2" : place === "top" ? "top-36" : "bottom-[30%]"}`;

export type ClockitVideoProps = {
  player: string; poster: string; durationSec: number;
  active: boolean; muted: boolean; paused: boolean;
  onEnded: () => void; onStarted?: () => void;
  // Where the video is and a way to move it, for picture-in-picture (it starts where the feed was and hands back where it got to).
  onPlayer?: (p: { time: () => number; seek: (sec: number) => void } | null) => void;
  // Where the video has got to, in seconds, as it plays: for its subtitles.
  onTime?: (sec: number) => void;
};

export default function ClockitVideo({ player, poster, durationSec, active, muted, paused, onEnded, onStarted, onPlayer, onTime }: ClockitVideoProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const sp = useRef<StreamPlayer | null>(null);
  const [progress, setProgress] = useState(0);
  const [noSdk, setNoSdk] = useState(false);
  // A poster that doesn't load (Stream has no picture for that video) is left out of the player's address too, since Stream's player
  // then shows "poster value should be a valid encoded URL" in place of the video (Adams, 19 Dec 2026).
  const [posterOk, setPosterOk] = useState(true);
  useEffect(() => setPosterOk(true), [poster]);
  const [startMuted] = useState(muted); // the frame's address keeps its first sound setting, so turning sound on doesn't reload it
  const cbs = useRef({ onEnded, onStarted, onPlayer, onTime });
  cbs.current = { onEnded, onStarted, onPlayer, onTime };
  const state = useRef({ active, muted, paused });
  state.current = { active, muted, paused };

  // Connect once the frame is there.
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    let off = false;
    let started = false;
    const handlers: [string, () => void][] = [];
    loadSdk().then((Stream) => {
      if (off) return;
      const p = Stream(f);
      sp.current = p;
      const on = (ev: string, fn: () => void) => { p.addEventListener(ev, fn); handlers.push([ev, fn]); };
      on("timeupdate", () => { const d = p.duration || durationSec; if (d > 0) setProgress(Math.min(1, p.currentTime / d)); cbs.current.onTime?.(Number(p.currentTime) || 0); });
      on("play", () => { if (!started) { started = true; cbs.current.onStarted?.(); } });
      on("ended", () => { setProgress(1); if (state.current.active) cbs.current.onEnded(); });
      cbs.current.onPlayer?.({ time: () => Number(p.currentTime) || 0, seek: (t) => { try { p.currentTime = Math.max(0, t); } catch { /* not seekable yet */ } } });
      p.muted = state.current.muted;
      if (state.current.active && !state.current.paused) void Promise.resolve(p.play()).catch(() => {});
    }).catch(() => { if (!off) setNoSdk(true); });
    return () => { off = true; const p = sp.current; if (p) handlers.forEach(([ev, fn]) => p.removeEventListener(ev, fn)); sp.current = null; cbs.current.onPlayer?.(null); };
  }, [player, posterOk]); // eslint-disable-line react-hooks/exhaustive-deps

  // Play while on screen and not paused; leaving the screen pauses it and sends it back to the start.
  useEffect(() => {
    const p = sp.current;
    if (!p) return;
    if (active && !paused) void Promise.resolve(p.play()).catch(() => {});
    else { p.pause(); if (!active) { try { p.currentTime = 0; } catch { /* not seekable yet */ } setProgress(0); cbs.current.onTime?.(0); } }
  }, [active, paused]);
  useEffect(() => { if (sp.current) sp.current.muted = muted; }, [muted]);

  // No SDK: the frame autoplays while active (muted, the browser's rule), and the end comes from the video's length.
  useEffect(() => {
    if (!noSdk || !active || paused || !(durationSec > 0)) return;
    const t0 = Date.now();
    const tick = setInterval(() => { const sec = (Date.now() - t0) / 1000; setProgress(Math.min(1, sec / durationSec)); cbs.current.onTime?.(sec); }, 250);
    const end = setTimeout(() => cbs.current.onEnded(), durationSec * 1000 + 400);
    cbs.current.onStarted?.();
    return () => { clearInterval(tick); clearTimeout(end); };
  }, [noSdk, active, paused, durationSec]);

  const params = new URLSearchParams({ preload: "auto", controls: "false", loop: "false", letterboxColor: "black" });
  // Only a full address goes to Stream's player (lib/screen-modes.ts streamPosterUrl): an empty or site-relative one breaks it.
  const posterUrl = streamPosterUrl(poster, typeof window === "undefined" ? undefined : window.location.origin);
  if (posterUrl && posterOk) params.set("poster", posterUrl);
  if (noSdk) { params.set("autoplay", active && !paused ? "true" : "false"); params.set("muted", "true"); }
  else params.set("muted", startMuted ? "true" : "false");
  // The frame is only re-made when the SDK is missing and the play state changes (its address carries autoplay then).
  const src = `${player}?${params.toString()}`;
  return (
    <div className="absolute inset-0 bg-black">
      {/* The poster first, so a slow network shows the picture straight away. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {poster && posterOk && <img src={poster} alt="" aria-hidden onError={() => setPosterOk(false)} className="absolute inset-0 h-full w-full object-contain" />}
      <iframe ref={frame} key={noSdk ? src : `${player}|${posterOk}`} src={src} title="Video" allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture" allowFullScreen
        className="pointer-events-none absolute inset-0 h-full w-full border-0" />
      <div className="absolute inset-x-0 bottom-0 z-10 h-[3px] bg-white/20" aria-hidden><div className="h-full bg-white/90 transition-[width] duration-200 ease-linear" style={{ width: `${progress * 100}%` }} /></div>
    </div>
  );
}

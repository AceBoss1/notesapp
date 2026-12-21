"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CubeVideoView } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { readCaptionPrefs } from "@/lib/caption-prefs-client";
import { CUBE_CAPTION_LANG } from "@/lib/cube/ai";
import { streamPosterUrl } from "@/lib/screen-modes";

// The NotesCube player (owner, 2 Dec 2026). Videos live on Cloudflare Stream like Media's (lib/media-rules streamPlayer/streamPoster),
// so this is Stream's own player in an iframe: adaptive quality for slow networks, captions and full screen come with it, and our server
// never carries the video. Stream's small player SDK (the same one components/moments/CaptionOverlay.tsx loads) tells the page when
// the video starts and where it is, so the watch page can count one view and keep the member's place. If the SDK is blocked the video
// still plays; only the view and the progress are reported less precisely (see onReady's fallback).
type StreamPlayer = {
  currentTime: number; paused: boolean; duration?: number; muted?: boolean;
  play: () => Promise<void> | void; pause: () => void;
  addEventListener: (ev: string, fn: () => void) => void; removeEventListener: (ev: string, fn: () => void) => void;
};
type StreamFn = (frame: HTMLIFrameElement) => StreamPlayer;
let sdk: Promise<StreamFn> | null = null;
export function loadSdk(): Promise<StreamFn> {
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

export const PROGRESS_EVERY_MS = 15_000;

// What the page can do with the playing video once the player is ready (the chapters jump with seek; the sponsored ads pause and resume
// it and read where it is). A video's player is Stream's, through its SDK; without the SDK there are no controls and no ads.
export type PlayerControl = {
  time: () => number; paused: () => boolean; seek: (sec: number) => void; play: () => void; pause: () => void;
  on: (ev: "play" | "pause" | "ended" | "timeupdate", fn: () => void) => () => void;
};

type PlayerProps = {
  video: CubeVideoView;
  // Translate with Nana (lib/cube/translate-server.ts): a caption track in that language was just made, so the player opens on it.
  captionLang?: string | null;
  startAt?: number;
  onFirstPlay?: () => void;
  onProgress?: (positionSec: number) => void; // every ~15 s while playing, and on pause / end
  onNoSdk?: () => void;
  onControl?: (c: PlayerControl | null) => void;
  overlay?: ReactNode; // drawn over the video (the sponsored ads), inside the same box
};

// Audio (owner, 3 Dec 2026) plays in the page's own <audio> with its cover; videos in Stream's player.
export default function CubePlayer(props: PlayerProps) {
  return props.video.playback?.audio ? <AudioPlayer {...props} /> : <VideoPlayer {...props} />;
}

// The cover, large and square on a blurred copy of itself, with the title and the browser's own audio controls (keyboard and screen
// readers know them; on phones they also show on the lock screen). The same view and progress reports as a video.
function AudioPlayer({ video, startAt = 0, onFirstPlay, onProgress, onControl, overlay }: PlayerProps) {
  const el = useRef<HTMLAudioElement>(null);
  const cbs = useRef({ onFirstPlay, onProgress, onControl });
  cbs.current = { onFirstPlay, onProgress, onControl };
  const src = video.playback!.audio!;
  const cover = video.thumbnail || video.playback?.poster || "";

  useEffect(() => {
    const a = el.current;
    if (!a) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let played = false;
    const report = () => { if (a.currentTime > 0) cbs.current.onProgress?.(Math.floor(a.currentTime)); };
    const onPlay = () => {
      if (!played) { played = true; cbs.current.onFirstPlay?.(); }
      if (!timer) timer = setInterval(() => { if (!a.paused) report(); }, PROGRESS_EVERY_MS);
    };
    const onStop = () => { report(); if (timer) { clearInterval(timer); timer = null; } };
    const onMeta = () => { if (startAt > 3 && startAt < (a.duration || Infinity) - 3) a.currentTime = startAt; };
    a.addEventListener("play", onPlay); a.addEventListener("pause", onStop); a.addEventListener("ended", onStop); a.addEventListener("loadedmetadata", onMeta);
    cbs.current.onControl?.({
      time: () => a.currentTime, paused: () => a.paused, seek: (t) => { a.currentTime = Math.max(0, t); void a.play().catch(() => undefined); },
      play: () => { void a.play().catch(() => undefined); }, pause: () => a.pause(),
      on: (ev, fn) => { a.addEventListener(ev, fn); return () => a.removeEventListener(ev, fn); },
    });
    return () => {
      cbs.current.onControl?.(null);
      if (timer) clearInterval(timer);
      a.removeEventListener("play", onPlay); a.removeEventListener("pause", onStop); a.removeEventListener("ended", onStop); a.removeEventListener("loadedmetadata", onMeta);
    };
  }, [src, startAt]);

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-black sm:rounded-2xl">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {cover ? <img src={cover} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl" /> : <div className="cube-pattern absolute inset-0" />}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 sm:gap-5 sm:p-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {cover ? <img src={cover} alt={`Cover of ${video.title}`} className="aspect-square h-[46%] rounded-xl object-cover shadow-2xl ring-1 ring-white/10 sm:h-[52%]" /> : null}
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#d4a64a]"><CubeIcon name="headphones" size={14} />Audio</p>
        <audio ref={el} src={src} controls preload="metadata" className="w-full max-w-xl" aria-label={`Play ${video.title}`} />
      </div>
      {overlay}
    </div>
  );
}

function VideoPlayer({ video, startAt = 0, onFirstPlay, onProgress, onNoSdk, onControl, overlay, captionLang }: PlayerProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  // Show captions (the member's caption settings, lib/caption-prefs.ts; Adams, 18 Dec 2026): once a member has chosen it, the video opens
  // with its captions on. Stream's player takes that only as it loads, so it's read once, before the player is drawn; its look stays
  // Stream's own (the CC menu in the player changes the rest).
  const [prefTrack, setTrack] = useState<string | null | undefined>(undefined);
  useEffect(() => { const p = readCaptionPrefs(); setTrack(p.chosen && p.show ? CUBE_CAPTION_LANG : null); }, []);
  const track = prefTrack === undefined ? undefined : captionLang || prefTrack;
  const cbs = useRef({ onFirstPlay, onProgress, onNoSdk, onControl });
  cbs.current = { onFirstPlay, onProgress, onNoSdk, onControl };
  const iframe = video.playback?.iframe;
  const poster = video.thumbnail || video.playback?.poster;
  // A poster that doesn't load is left out of the player's address: Stream's player shows "poster value should be a valid encoded URL"
  // in place of the video then (Adams, 19 Dec 2026, older videos).
  // It's checked before the player is drawn (at most 2.5 seconds), since changing the player's address later would reload it.
  const [posterCheck, setPosterCheck] = useState<"checking" | "ok" | "bad">("checking");
  useEffect(() => {
    if (!poster || typeof Image === "undefined") { setPosterCheck("ok"); return; }
    setPosterCheck("checking");
    let live = true;
    const img = new Image();
    const done = (r: "ok" | "bad") => { if (live) { live = false; setPosterCheck(r); } };
    img.onload = () => done("ok");
    img.onerror = () => done("bad");
    const t = setTimeout(() => done("ok"), 2500);
    img.src = poster;
    return () => { live = false; clearTimeout(t); };
  }, [poster]);
  const posterOk = posterCheck !== "bad";

  useEffect(() => {
    if (!iframe || !frame.current) return;
    let live = true;
    let player: StreamPlayer | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let played = false;
    const report = () => { if (player && player.currentTime > 0) cbs.current.onProgress?.(Math.floor(player.currentTime)); };
    const onPlay = () => {
      if (!played) { played = true; cbs.current.onFirstPlay?.(); }
      if (!timer) timer = setInterval(() => { if (player && !player.paused) report(); }, PROGRESS_EVERY_MS);
    };
    const onStop = () => { report(); if (timer) { clearInterval(timer); timer = null; } };
    loadSdk().then((Stream) => {
      if (!live || !frame.current) return;
      player = Stream(frame.current);
      player.addEventListener("play", onPlay);
      player.addEventListener("pause", onStop);
      player.addEventListener("ended", onStop);
      const p = player;
      cbs.current.onControl?.({
        time: () => Number(p.currentTime) || 0, paused: () => !!p.paused,
        seek: (t) => { p.currentTime = Math.max(0, t); void Promise.resolve(p.play()).catch(() => undefined); },
        play: () => { void Promise.resolve(p.play()).catch(() => undefined); }, pause: () => p.pause(),
        on: (ev, fn) => { p.addEventListener(ev, fn); return () => p.removeEventListener(ev, fn); },
      });
    }).catch(() => { if (live) cbs.current.onNoSdk?.(); });
    return () => {
      live = false;
      cbs.current.onControl?.(null);
      if (timer) clearInterval(timer);
      if (player) { player.removeEventListener("play", onPlay); player.removeEventListener("pause", onStop); player.removeEventListener("ended", onStop); }
    };
  }, [iframe, track, posterCheck]); // track and the poster check: the player is only drawn once both are known

  if (!iframe) {
    const msg = video.status === "processing" || video.status === "uploading" ? "This video is still processing. It will play here as soon as it's ready."
      : video.status === "failed" ? "This video couldn't be processed." : video.status === "removed" ? "This video was removed." : "This video can't be played right now.";
    return (
      <div className="relative aspect-video w-full overflow-hidden bg-black sm:rounded-2xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {poster && posterOk ? <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover opacity-30" /> : <div className="cube-pattern absolute inset-0" />}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#7A0328] text-white"><CubeIcon name={video.status === "processing" ? "clock" : "play"} size={26} /></span>
          <p className="max-w-sm text-sm text-white">{msg}</p>
        </div>
      </div>
    );
  }

  const q = new URLSearchParams({ primaryColor: "#d4a64a", letterboxColor: "transparent", preload: "metadata" });
  const posterUrl = streamPosterUrl(poster, typeof window === "undefined" ? undefined : window.location.origin);
  if (posterUrl && posterOk) q.set("poster", posterUrl);
  if (startAt > 3) q.set("startTime", `${Math.floor(startAt)}s`);
  if (track) q.set("defaultTextTrack", track);
  const src = `${iframe}${iframe.includes("?") ? "&" : "?"}${q}`;
  return (
    <div className="relative aspect-video w-full overflow-hidden bg-black sm:rounded-2xl">
      {track !== undefined && posterCheck !== "checking" && <iframe
        key={track ?? "none"}
        ref={frame}
        src={src}
        title={video.title}
        className="absolute inset-0 h-full w-full border-0"
        allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
      />}
      {overlay}
    </div>
  );
}

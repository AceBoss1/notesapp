"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CubeVideoView } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { CUBE_WORDMARK_SHADOW, CubeWordmark } from "./ui";
import { readCaptionPrefs } from "@/lib/caption-prefs-client";
import { CUBE_CAPTION_LANG } from "@/lib/cube/ai";
import { streamPosterUrl } from "@/lib/screen-modes";
import { TRANSLATE_LANGUAGES } from "@/lib/translate";
import { creatorLink } from "@/lib/referrals";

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
  autoPlay?: boolean; // opened by Up next autoplay (components/cube/CubeAutoplay.tsx): start playing at once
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

function VideoPlayer({ video, startAt = 0, autoPlay = false, onFirstPlay, onProgress, onNoSdk, onControl, overlay, captionLang }: PlayerProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // Show captions (the member's caption settings, lib/caption-prefs.ts; Adams, 18 Dec 2026): once a member has chosen it, the video opens
  // with its captions on. Stream's player takes that only as it loads, so it's read once, before the player is drawn; its look stays
  // Stream's own (the CC menu in the player changes the rest).
  const [prefTrack, setTrack] = useState<string | null | undefined>(undefined);
  useEffect(() => { const p = readCaptionPrefs(); setTrack(p.chosen && p.show ? CUBE_CAPTION_LANG : null); }, []);
  // CC in our own controls: null = off; undefined = not read yet. Turning it on or off reloads Stream's player at the same place.
  const [ccPick, setCcPick] = useState<string | null | undefined>(undefined);
  // Translate with Nana picking a language starts its captions, whatever CC was set to before.
  useEffect(() => { if (captionLang) setCcPick(undefined); }, [captionLang]);
  const track = prefTrack === undefined ? undefined : ccPick !== undefined ? ccPick : captionLang || prefTrack;
  // Our own controls need Stream's SDK; without it (blocked) the player keeps Stream's own controls so the video still works.
  const [sdkState, setSdkState] = useState<"loading" | "ok" | "none">("loading");
  useEffect(() => { let live = true; loadSdk().then(() => live && setSdkState("ok"), () => live && setSdkState("none")); return () => { live = false; }; }, []);
  const ctl = useRef<PlayerControl & { raw: StreamPlayer } | null>(null);
  const [st, setSt] = useState({ playing: false, t: 0, d: video.durationSec ?? 0, muted: false, rate: 1 });
  const resumeAt = useRef(startAt);
  // Where the player starts, fixed when the player is (re)loaded: on opening, switching subtitles or controls, or a jump from the
  // page. It must not follow the playing time, or the player's address changes as it plays and the browser reloads it, paused
  // (owner, 21 Dec 2026: "the video only plays 3 seconds and pauses").
  const [controlsUp, setControlsUp] = useState(true);
  const frameStart = useRef<{ key: string; at: number }>({ key: "", at: startAt });
  // "Stream's controls" in the settings menu (owner, 21 Dec 2026): Stream's own player for this video, for quality, picture-in-picture
  // and casting, which our own buttons can't offer. For this video only; "NotesCube controls" at the top brings ours back.
  const [streamUi, setStreamUi] = useState(false);
  useEffect(() => { resumeAt.current = startAt; }, [startAt]); // a jump from the page (Translate with Nana) starts there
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
      const sync = () => { resumeAt.current = Number(p.currentTime) || resumeAt.current; setSt((x) => ({ ...x, playing: !p.paused, t: Number(p.currentTime) || 0, d: Number(p.duration) || x.d, muted: !!p.muted })); };
      for (const ev of ["play", "pause", "ended", "timeupdate", "loadedmetadata", "volumechange", "seeked"]) p.addEventListener(ev, sync);
      const c: PlayerControl = {
        time: () => Number(p.currentTime) || 0, paused: () => !!p.paused,
        seek: (t) => { p.currentTime = Math.max(0, t); void Promise.resolve(p.play()).catch(() => undefined); },
        play: () => { void Promise.resolve(p.play()).catch(() => undefined); }, pause: () => p.pause(),
        on: (ev, fn) => { p.addEventListener(ev, fn); return () => p.removeEventListener(ev, fn); },
      };
      ctl.current = { ...c, raw: p };
      cbs.current.onControl?.(c);
    }).catch(() => { if (live) cbs.current.onNoSdk?.(); });
    return () => {
      live = false;
      cbs.current.onControl?.(null);
      ctl.current = null;
      if (timer) clearInterval(timer);
      if (player) { player.removeEventListener("play", onPlay); player.removeEventListener("pause", onStop); player.removeEventListener("ended", onStop); }
    };
  }, [iframe, track, posterCheck, sdkState, streamUi]); // track and the poster check: the player is only drawn once both are known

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
  const frameKey = `${track ?? "none"}|${streamUi ? "stream" : "ours"}|${sdkState}|${startAt}`;
  if (frameStart.current.key !== frameKey) frameStart.current = { key: frameKey, at: resumeAt.current };
  if (frameStart.current.at > 3) q.set("startTime", `${Math.floor(frameStart.current.at)}s`);
  if (sdkState === "ok" && !streamUi) q.set("controls", "false");
  if (track) q.set("defaultTextTrack", track);
  if (autoPlay) q.set("autoplay", "true");
  const src = `${iframe}${iframe.includes("?") ? "&" : "?"}${q}`;
  const ccLang = captionLang || CUBE_CAPTION_LANG;
  return (
    <div ref={box} className="cube-player relative aspect-video [container-type:inline-size] w-full overflow-hidden bg-black sm:rounded-2xl [&:fullscreen]:rounded-none">
      {track !== undefined && posterCheck !== "checking" && sdkState !== "loading" && <iframe
        key={`${track ?? "none"}-${streamUi ? "stream" : "ours"}`}
        ref={frame}
        src={src}
        title={video.title}
        className="absolute inset-0 h-full w-full border-0"
        allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
      />}
      <BrandLayer video={video} account={sdkState === "ok" && !streamUi && controlsUp} />
      {sdkState === "ok" && !streamUi && <TapControls video={video} st={st} ctl={ctl} box={box} cc={!!track} onCc={() => { setCcPick(track ? null : ccLang); }}
        track={track ?? null} langs={video.captionLangs ?? [ccLang]} onTrack={(l) => setCcPick(l)} onStreamUi={() => setStreamUi(true)} onShown={setControlsUp} />}
      {streamUi && <button type="button" onClick={() => setStreamUi(false)} className="absolute left-1/2 top-[2cqw] z-10 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[11px] font-semibold text-white ring-1 ring-[#d4a64a]/60 backdrop-blur-sm hover:bg-black/80">NotesCube controls</button>}
      {overlay}
    </div>
  );
}

// ── Our own controls over the video (owner, 21 Dec 2026: "clear when playing without anything only subtitle ... when screen is tapped it
// shows the other things ... must not follow YouTube pattern or layout, just do something better ... in our unique layout") ──
// Playing: only the picture and its subtitles. A tap shows the controls for 3.5 seconds (they stay while paused); a second tap hides
// them. Double-tap the left or right third to go back or on 10 seconds. The layout is NotesCube's: the channel and title in the bottom bar
// (the top keeps NotesCube and the channel), the NotesCube square as the play button between two 10-second rings, and a frosted bar at the bottom
// with the gold timeline, the time and the buttons. Keyboard: Space or K, ←/→ (10 s), M, C, F.
type St = { playing: boolean; t: number; d: number; muted: boolean; rate: number };
const RATES = [0.75, 1, 1.25, 1.5, 2];
const clock = (s: number) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };

function TapControls({ video, st, ctl, box, cc, onCc, onShown, track, langs, onTrack, onStreamUi }: { video: CubeVideoView; st: St; ctl: React.MutableRefObject<(PlayerControl & { raw: StreamPlayer }) | null>; box: React.RefObject<HTMLDivElement>; cc: boolean; onCc: () => void; onShown?: (on: boolean) => void;
  track: string | null; langs: string[]; onTrack: (lang: string | null) => void; onStreamUi: () => void }) {
  const [vol, setVol] = useState(1);
  const [shown, setShown] = useState(true);
  useEffect(() => { onShown?.(shown); }, [shown, onShown]);
  const [menu, setMenu] = useState(false);
  const [rate, setRate] = useState(1);
  const [full, setFull] = useState(false);
  const [flash, setFlash] = useState<"back" | "on" | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef<{ at: number; x: number } | null>(null);
  const single = useRef<ReturnType<typeof setTimeout> | null>(null);

  const keep = (on = true) => { if (hide.current) clearTimeout(hide.current); setShown(on); if (on) hide.current = setTimeout(() => setShown(false), 3500); };
  useEffect(() => { if (!st.playing) { if (hide.current) clearTimeout(hide.current); setShown(true); } else keep(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [st.playing]);
  useEffect(() => { const f = () => setFull(document.fullscreenElement === box.current); document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, [box]);

  const c = () => ctl.current;
  const toggle = () => { const x = c(); if (!x) return; if (x.paused()) x.play(); else x.pause(); keep(true); };
  const skip = (by: number) => { const x = c(); if (!x) return; x.seek(Math.min(Math.max(0, x.time() + by), (st.d || Infinity) - 0.5)); setFlash(by < 0 ? "back" : "on"); setTimeout(() => setFlash(null), 600); keep(true); };
  const mute = () => { const x = c(); if (x) { x.raw.muted = !x.raw.muted; keep(true); } };
  const setSpeed = (r: number) => { const x = c(); if (x) { (x.raw as unknown as { playbackRate: number }).playbackRate = r; setRate(r); keep(true); } };
  const setVolume = (v: number) => { const x = c(); if (x) { (x.raw as unknown as { volume: number }).volume = v; x.raw.muted = v === 0; setVol(v); keep(true); } };
  const langName = (l: string) => (TRANSLATE_LANGUAGES as Record<string, string>)[l] ?? l.toUpperCase();
  const item = (on: boolean) => `block w-full rounded px-2 py-1 text-left text-xs ${on ? "bg-[#7A0328] text-white" : "text-white/85 hover:bg-white/10"}`;
  const fullscreen = () => { const b = box.current; if (!b) return; if (document.fullscreenElement) void document.exitFullscreen(); else void b.requestFullscreen?.().catch(() => undefined); keep(true); };
  const share = async () => { const url = creatorLink(window.location.href, video.channel?.username); try { if (navigator.share) await navigator.share({ title: video.title, url }); else await navigator.clipboard.writeText(url); } catch { /* cancelled */ } keep(true); };

  // A tap anywhere that isn't a button: show or hide; two quick taps on a side: skip.
  const onTap = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button,[role=slider]")) return;
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, now = Date.now();
    const prev = lastTap.current; lastTap.current = { at: now, x };
    if (prev && now - prev.at < 300 && (x < 0.33 || x > 0.67)) { if (single.current) clearTimeout(single.current); lastTap.current = null; skip(x < 0.33 ? -10 : 10); return; }
    if (single.current) clearTimeout(single.current);
    single.current = setTimeout(() => { setMenu(false); if (shown) { if (st.playing) { if (hide.current) clearTimeout(hide.current); setShown(false); } } else keep(true); }, 220);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (box.current?.querySelector('[aria-label="Sponsored ad"]')) return; // an ad break is on: its own buttons, and the video stays paused
    const k = e.key.toLowerCase();
    if (k === " " || k === "k") { e.preventDefault(); toggle(); } else if (k === "arrowleft") skip(-10); else if (k === "arrowright") skip(10);
    else if (k === "m") mute(); else if (k === "c") { onCc(); keep(true); } else if (k === "f") fullscreen(); else return;
  };
  const seekTo = (e: React.PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); c()?.seek(f * (st.d || 0)); keep(true); };
  const pct = st.d ? Math.min(100, (st.t / st.d) * 100) : 0;
  const ch = video.channel;
  const vis = shown ? "opacity-100" : "pointer-events-none opacity-0";

  return (
    <div className={`absolute inset-0 z-10 select-none outline-none ${shown ? "" : "cursor-none"}`} onPointerUp={onTap} onKeyDown={onKey} tabIndex={0}
      aria-label={`${video.title}: video. Tap to show the controls.`} onMouseMove={() => { if (!shown) keep(true); }}>
      {/* skip ripples */}
      {flash && <div className={`pointer-events-none absolute inset-y-0 ${flash === "back" ? "left-0 rounded-r-full" : "right-0 rounded-l-full"} flex w-1/3 items-center justify-center bg-white/10 text-sm font-bold text-white`}>{flash === "back" ? "« 10 s" : "10 s »"}</div>}

      <div className={`transition-opacity duration-200 ${vis}`}>
        {/* a soft shade at the top so the two logos stay readable over a bright picture; the logos themselves are BrandLayer's */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[22%] bg-gradient-to-b from-black/45 to-transparent" />

        {/* centre: back 10, the NotesCube square, on 10 */}
        <div className="absolute inset-0 flex items-center justify-center gap-6 sm:gap-10">
          <button type="button" onClick={() => skip(-10)} aria-label="Back 10 seconds" className="flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-black/30 text-[11px] font-bold text-white backdrop-blur-sm">−10</button>
          <button type="button" onClick={toggle} aria-label={st.playing ? "Pause" : "Play"}
            className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#7A0328]/90 text-white shadow-[0_6px_24px_rgba(0,0,0,.5)] ring-2 ring-[#d4a64a]/70 backdrop-blur-sm sm:h-[72px] sm:w-[72px]">
            <CubeIcon name={st.playing ? "pause" : "play"} size={30} filled />
          </button>
          <button type="button" onClick={() => skip(10)} aria-label="On 10 seconds" className="flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-black/30 text-[11px] font-bold text-white backdrop-blur-sm">+10</button>
        </div>

        {/* bottom: everything else in one frosted bar (owner, 21 Dec 2026: "everything on top bar put on down bar including cc"):
            the title and channel, the gold timeline, then the time, CC and sound on the left and share, speed and full screen on the right */}
        <div className="absolute inset-x-2 bottom-2 rounded-xl bg-black/50 px-3 pb-1.5 pt-2 backdrop-blur-md sm:inset-x-3 sm:bottom-3">
          <p className="truncate text-[12px] font-semibold leading-tight text-white sm:text-[13px]">{video.title}<span className="font-normal text-white/60"> · {ch.brandName || ch.name}</span></p>
          <div role="slider" aria-label="Where you are in the video" aria-valuemin={0} aria-valuemax={Math.round(st.d)} aria-valuenow={Math.round(st.t)} aria-valuetext={`${clock(st.t)} of ${clock(st.d)}`}
            className="group relative h-4 cursor-pointer touch-none" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seekTo(e); }} onPointerMove={(e) => { if (e.buttons) seekTo(e); }}>
            <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/25" />
            <div className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-[#d4a64a]" style={{ width: `${pct}%` }} />
            <div className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[3px] bg-[#7A0328] ring-2 ring-[#d4a64a]" style={{ left: `${pct}%` }} />
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-white">
            <span className="font-mono text-[11px] tabular-nums text-white/90">{clock(st.t)} <span className="text-white/50">/ {clock(st.d)}</span></span>
            <button type="button" onClick={() => { onCc(); keep(true); }} aria-pressed={cc} aria-label={cc ? "Subtitles on: turn off" : "Subtitles off: turn on"}
              className={`ml-2 rounded-md border px-1.5 py-px text-[10px] font-bold tracking-wide ${cc ? "border-[#d4a64a] bg-[#d4a64a] text-black" : "border-white/60 text-white"}`}>CC</button>
            <button type="button" onClick={mute} aria-label={st.muted ? "Sound off: turn on" : "Sound on: mute"} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9h3l5-4v14l-5-4H4z" />{st.muted ? <path d="m16 9 5 6m0-6-5 6" /> : <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />}</svg>
            </button>
            <span className="flex-1" />
            <button type="button" onClick={share} aria-label="Share this video" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"><CubeIcon name="share" size={18} /></button>
            <div className="relative">
              <button type="button" onClick={() => { setMenu((m) => !m); keep(true); }} aria-label="Settings: speed, volume, subtitles" aria-expanded={menu} className="flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 text-[11px] font-bold hover:bg-white/10">{rate === 1 ? <CubeIcon name="settings" size={18} /> : `${rate}×`}</button>
              {menu && <div role="menu" aria-label="Player settings" className="absolute bottom-10 right-0 max-h-[calc(56cqw-5.5rem)] w-52 overflow-y-auto overscroll-contain rounded-lg bg-[#141414]/95 p-1.5 shadow-xl ring-1 ring-white/10 [container-type:normal]">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#d4a64a]">Speed</p>
                <div className="grid grid-cols-5 gap-0.5 px-1">
                  {RATES.map((r) => <button key={r} type="button" onClick={() => setSpeed(r)} aria-pressed={r === rate} className={`rounded px-1 py-1 text-center text-[11px] ${r === rate ? "bg-[#7A0328] text-white" : "text-white/85 hover:bg-white/10"}`}>{r === 1 ? "1×" : `${r}×`}</button>)}
                </div>
                <label className="mt-1.5 block px-2 text-[10px] font-semibold uppercase tracking-wider text-[#d4a64a]" htmlFor="cube-vol">Volume</label>
                <input id="cube-vol" type="range" min={0} max={1} step={0.05} value={st.muted ? 0 : vol} onChange={(e) => setVolume(Number(e.target.value))}
                  aria-valuetext={`${Math.round((st.muted ? 0 : vol) * 100)}%`} className="mx-2 my-1 w-[calc(100%-1rem)] accent-[#d4a64a]" />
                <p className="mt-1 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#d4a64a]">Subtitles</p>
                <button type="button" onClick={() => onTrack(null)} aria-pressed={!track} className={item(!track)}>Off</button>
                {langs.map((l) => <button key={l} type="button" onClick={() => onTrack(l)} aria-pressed={track === l} className={item(track === l)}>{langName(l)}</button>)}
                <div className="my-1 h-px bg-white/10" />
                <button type="button" onClick={onStreamUi} className="block w-full rounded px-2 py-1.5 text-left text-xs text-white/85 hover:bg-white/10">
                  Stream&rsquo;s controls<span className="block text-[10px] text-white/50">Quality, picture-in-picture and casting</span>
                </button>
              </div>}
            </div>
            <button type="button" onClick={fullscreen} aria-label={full ? "Leave full screen" : "Full screen"} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">{full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Channel branding on every video (owner, 21 Dec 2026), like a TV channel's: the NotesCube logo top left, then an 18+ or For kids
// badge where one applies; the channel's logo and name top right; and the channel's name (its own, like "AceTV", else the account's)
// faint and diagonal across the middle. It never takes a tap (pointer-events none) and stays while the controls are up: the top is
// NotesCube on the left and the channel on the right, everything else sits in the bottom bar (owner, 21 Dec 2026). The channel's icon
// is its own logo, else the member's or organisation's picture; its name is its own, else the account's. Sized in container units, so it's the same on a
// phone, a computer and full screen.
// Top right (owner, 21 Dec 2026): the channel's icon while the video plays; on a tap, with the controls up, the #NotesApp account behind
// it (its picture and @username), back to the channel's icon when the controls go.
function BrandLayer({ video, account }: { video: CubeVideoView; account: boolean }) {
  const ch = video.channel;
  const name = ch.brandName || ch.name;
  const icon = ch.brandLogo || ch.avatar; // the channel's own icon, else the member's or organisation's picture
  const badge = video.ageRestricted ? { text: "18+", cls: "bg-[#b3121f] text-white" } : video.madeForKids ? { text: "For kids", cls: "bg-[#1f7a3a] text-white" } : null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden" aria-hidden="true" data-brand-layer>
      <div className="absolute left-[2.2cqw] top-[2cqw] flex items-center gap-[1.2cqw] opacity-95">
        <CubeWordmark size={0} className="!h-[4.2cqw] !w-auto" />
        {badge && <span className={`rounded-[0.6cqw] px-[0.9cqw] py-[0.25cqw] text-[1.9cqw] font-bold leading-none shadow-[0_1px_3px_rgba(0,0,0,.5)] ${badge.cls}`}>{badge.text}</span>}
      </div>
      {account ? (
        <div className="absolute right-[2.2cqw] top-[2cqw] flex items-center gap-[1cqw] opacity-95" data-brand-account>
          <span className="max-w-[24cqw] truncate text-[2.3cqw] font-bold text-white [text-shadow:0_1px_3px_rgba(0,0,0,.7)]">@{ch.username}</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {ch.avatar ? <img src={ch.avatar} alt="" className="h-[6.5cqw] w-[6.5cqw] rounded-full object-cover ring-[0.3cqw] ring-[#d4a64a]/80" />
            : <span className="flex h-[6.5cqw] w-[6.5cqw] items-center justify-center rounded-full bg-[#7A0328] text-[3cqw] font-bold text-white ring-[0.3cqw] ring-[#d4a64a]/80">{(ch.name || "?")[0]}</span>}
        </div>
      ) : (
      <div className="absolute right-[2.2cqw] top-[2cqw] flex items-center gap-[1cqw] opacity-95">
        {/* the channel's logo and wordmark: its name always beside its icon, its own logo too (owner, 22 Dec 2026: "Show name beside logo") */}
        {/* with the NotesCube wordmark's own shadow (owner, 22 Dec 2026: "with shadow settings exactly as on NotesCube wordmark") */}
        <span className="max-w-[22cqw] truncate text-[2.3cqw] font-bold text-white" style={{ filter: CUBE_WORDMARK_SHADOW }} data-brand-name>{name}</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {icon ? <img src={icon} alt="" style={{ filter: CUBE_WORDMARK_SHADOW }} className={`max-h-[6.5cqw] max-w-[14cqw] object-contain ${ch.brandLogo ? "" : "h-[6.5cqw] w-[6.5cqw] rounded-[1.2cqw] object-cover ring-[0.3cqw] ring-[#d4a64a]/80"}`} />
          : <span className="flex h-[6.5cqw] w-[6.5cqw] items-center justify-center rounded-[1.2cqw] bg-[#7A0328] text-[3cqw] font-bold text-white ring-[0.3cqw] ring-[#d4a64a]/80">{(name || "?")[0]}</span>}
      </div>
      )}
      {name && <div className="absolute inset-0 flex items-center justify-center">
        <span className="-rotate-[18deg] whitespace-nowrap text-[7.5cqw] font-black uppercase tracking-[0.12em] text-white/[0.09] [text-shadow:0_0_1px_rgba(0,0,0,.15)]">{name}</span>
      </div>}
    </div>
  );
}

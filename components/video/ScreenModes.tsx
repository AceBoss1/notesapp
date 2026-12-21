"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  docPipSupported, enterVideoPip, fullscreenElement, fullscreenSupported, inVideoPip, leaveVideoPip, openDocPip, pipWindowSize, streamHls,
  streamPipSrc, toggleFullscreen, videoFullscreenOnly, videoPipSupported,
} from "@/lib/screen-modes";

// Picture-in-picture and full screen buttons for the players (lib/screen-modes.ts says which way each player gets them). The hooks
// keep the buttons honest: a button only shows where the browser can do it, and it shows which way it is (enter or exit).

export type ModeState = { supported: boolean; on: boolean; toggle: () => void };
const OFF: ModeState = { supported: false, on: false, toggle: () => undefined };

// Full screen for a box (the whole player, with its buttons and chat). Where a page element can't go full screen (iPhone Safari), the
// video in it goes full screen in the phone's own player, if there is one.
export function useFullscreen(box: RefObject<HTMLElement | null>, video?: () => HTMLVideoElement | null | undefined): ModeState {
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const vid = useRef(video); vid.current = video;
  useEffect(() => {
    setSupported(fullscreenSupported(box.current) || videoFullscreenOnly(vid.current?.()));
    const change = () => setOn(!!box.current && fullscreenElement() === box.current);
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("webkitfullscreenchange", change);
    return () => { document.removeEventListener("fullscreenchange", change); document.removeEventListener("webkitfullscreenchange", change); };
  }, [box]);
  const toggle = useCallback(() => { void toggleFullscreen(box.current, vid.current?.()); }, [box]);
  return supported ? { supported, on, toggle } : OFF;
}

// The browser's picture-in-picture for one of our <video>s (calls, lives). `ready` says whether there is a picture to show now (a call
// that's up, a live with its camera on): the button hides until then.
export function useVideoPip(getVideo: () => HTMLVideoElement | null | undefined, ready: boolean): ModeState & { error: string } {
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const [error, setError] = useState("");
  const get = useRef(getVideo); get.current = getVideo;
  useEffect(() => { setSupported(videoPipSupported()); }, []);
  useEffect(() => {
    const sync = () => setOn(inVideoPip(get.current()));
    document.addEventListener("enterpictureinpicture", sync, true);
    document.addEventListener("leavepictureinpicture", sync, true);
    document.addEventListener("webkitpresentationmodechanged", sync, true);
    return () => {
      document.removeEventListener("enterpictureinpicture", sync, true);
      document.removeEventListener("leavepictureinpicture", sync, true);
      document.removeEventListener("webkitpresentationmodechanged", sync, true);
    };
  }, []);
  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(""), 4000); return () => clearTimeout(t); }, [error]);
  const toggle = useCallback(() => {
    const v = get.current();
    if (!v) return;
    if (inVideoPip(v)) { void leaveVideoPip(v); return; }
    enterVideoPip(v).catch(() => setError("Picture-in-picture didn't start. Try again once the video is playing."));
  }, []);
  // Chrome can also open it by itself when you switch tabs in a video call (the "enterpictureinpicture" media action).
  useEffect(() => {
    if (!ready || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession as MediaSession & { setActionHandler: (a: string, h: (() => void) | null) => void };
    try { ms.setActionHandler("enterpictureinpicture", () => { const v = get.current(); if (v && !inVideoPip(v)) void enterVideoPip(v).catch(() => undefined); }); } catch { return; }
    return () => { try { ms.setActionHandler("enterpictureinpicture", null); } catch { /* not supported */ } };
  }, [ready]);
  return supported && ready ? { supported, on, toggle, error } : { ...OFF, error };
}

// Picture-in-picture for a Cloudflare Stream video shown without controls (ClockIt-Na). On Chrome or Edge on a computer, a small window
// with Stream's own player in it, starting where the feed was. Elsewhere (Safari, iPhones, Android) the video's HLS address plays in a
// <video> of ours, which goes into picture-in-picture: `prepare` loads it ahead (when the menu opens), because browsers only start
// picture-in-picture straight from a tap. `onDone` gets the time the small window reached, so the feed carries on from there.
export function useStreamPip({ player, poster, portrait = true, onDone }: { player: string; poster?: string; portrait?: boolean; onDone: (at: number | null) => void }) {
  const [mode, setMode] = useState<"doc" | "video" | null>(null);
  const [on, setOn] = useState(false);
  const hidden = useRef<HTMLVideoElement | null>(null);
  const done = useRef(onDone); done.current = onDone;
  const hls = streamHls(player);

  useEffect(() => {
    if (docPipSupported()) { setMode("doc"); return; }
    if (!hls || !videoPipSupported()) { setMode(null); return; }
    const probe = document.createElement("video");
    setMode(probe.canPlayType("application/vnd.apple.mpegurl") ? "video" : null);
  }, [hls]);

  const drop = useCallback(() => { const v = hidden.current; hidden.current = null; if (v) { v.pause(); v.removeAttribute("src"); v.load(); v.remove(); } }, []);
  useEffect(() => drop, [drop]);

  const prepare = useCallback(() => {
    if (mode !== "video" || hidden.current || !hls) return;
    const v = document.createElement("video");
    v.playsInline = true; v.preload = "metadata"; v.muted = true; v.src = hls;
    if (poster) v.poster = poster;
    // Kept in the page (some browsers only put a video that's in the page into picture-in-picture), out of sight.
    Object.assign(v.style, { position: "fixed", left: "0", bottom: "0", width: "2px", height: "2px", opacity: "0", pointerEvents: "none" });
    v.addEventListener("leavepictureinpicture", () => { const at = v.currentTime; setOn(false); drop(); done.current(at); });
    v.addEventListener("webkitpresentationmodechanged", () => {
      if ((v as HTMLVideoElement & { webkitPresentationMode?: string }).webkitPresentationMode === "inline" && hidden.current === v) { const at = v.currentTime; setOn(false); drop(); done.current(at); }
    });
    document.body.appendChild(v);
    hidden.current = v;
  }, [mode, hls, poster, drop]);

  const open = useCallback(async (at: number, muted: boolean): Promise<boolean> => {
    if (mode === "doc") {
      try {
        const win = await openDocPip(pipWindowSize(portrait, window.screen?.width || 1280));
        const f = win.document.createElement("iframe");
        f.src = streamPipSrc(player, { at, muted, poster, origin: window.location.origin });
        f.allow = "autoplay; encrypted-media; fullscreen";
        f.title = "Video";
        win.document.body.appendChild(f);
        setOn(true);
        // Where the small window got to: Stream's player SDK, loaded into that window, reads it when the window closes.
        let reached: number | null = null;
        const s = win.document.createElement("script");
        s.src = "https://embed.cloudflarestream.com/embed/sdk.latest.js";
        s.onload = () => {
          const S = (win as unknown as { Stream?: (f: HTMLIFrameElement) => { currentTime: number; addEventListener: (e: string, fn: () => void) => void } }).Stream;
          if (!S) return;
          const p = S(f);
          p.addEventListener("timeupdate", () => { reached = Number(p.currentTime) || reached; });
        };
        win.document.head.appendChild(s);
        win.addEventListener("pagehide", () => { setOn(false); done.current(reached); }, { once: true });
        return true;
      } catch { return false; }
    }
    const v = hidden.current;
    if (mode !== "video" || !v) return false;
    try {
      v.muted = muted;
      if (at > 1) v.currentTime = at;
      // Ask for the small window first, straight from the tap (Safari and iPhones want that), then start the video in it.
      const entering = enterVideoPip(v);
      void v.play().catch(() => { v.muted = true; return v.play().catch(() => undefined); });
      await entering;
      setOn(true);
      return true;
    } catch { return false; }
  }, [mode, player, poster, portrait]);

  const close = useCallback(() => {
    if (mode === "doc") { (window as unknown as { documentPictureInPicture?: { window: Window | null } }).documentPictureInPicture?.window?.close(); return; }
    void leaveVideoPip(hidden.current);
  }, [mode]);

  return { supported: mode !== null, on, prepare, open, close };
}

// Picture-in-picture for something that isn't a video (a NotesDrama panel): `draw` paints it on a canvas a few times a second, the canvas
// is streamed into a <video> of ours, and that video goes into picture-in-picture. `prepare` sets it up ahead (on the button's first
// touch), so the tap itself only has to open the window. While it's open, the small window's play and pause buttons call onPlay and
// onPause. The canvas only draws while it's prepared or open.
type CanvasParts = { canvas: HTMLCanvasElement; video: HTMLVideoElement; timer: ReturnType<typeof setInterval>; idle: ReturnType<typeof setTimeout> | null };
export function useCanvasPip(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, opts: { width?: number; height?: number; fps?: number; onPlay?: () => void; onPause?: () => void; onOpen?: () => void } = {}) {
  const { width = 360, height = 640, fps = 4 } = opts;
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const [error, setError] = useState("");
  const parts = useRef<CanvasParts | null>(null);
  const paint = useRef(draw); paint.current = draw;
  const cbs = useRef(opts); cbs.current = opts;
  useEffect(() => {
    const c = document.createElement("canvas") as HTMLCanvasElement & { captureStream?: unknown };
    setSupported(videoPipSupported() && typeof c.captureStream === "function");
  }, []);
  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(""), 4000); return () => clearTimeout(t); }, [error]);

  const drop = useCallback(() => {
    const p = parts.current;
    parts.current = null;
    if (!p) return;
    clearInterval(p.timer); if (p.idle) clearTimeout(p.idle);
    const st = p.video.srcObject as MediaStream | null;
    st?.getTracks().forEach((t) => t.stop());
    p.video.srcObject = null; p.video.remove();
  }, []);
  useEffect(() => drop, [drop]);

  const prepare = useCallback(() => {
    if (parts.current || !supported) return;
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const tick = () => { try { paint.current(ctx, width, height); } catch { /* a bad frame is skipped */ } };
    tick();
    const video = document.createElement("video");
    video.muted = true; video.playsInline = true; video.autoplay = true;
    video.srcObject = (canvas as HTMLCanvasElement & { captureStream: (fps?: number) => MediaStream }).captureStream(fps);
    Object.assign(video.style, { position: "fixed", left: "0", bottom: "0", width: "2px", height: "2px", opacity: "0", pointerEvents: "none" });
    video.addEventListener("leavepictureinpicture", () => { setOn(false); drop(); });
    video.addEventListener("webkitpresentationmodechanged", () => { if ((video as HTMLVideoElement & { webkitPresentationMode?: string }).webkitPresentationMode === "inline") { setOn(false); drop(); } });
    document.body.appendChild(video);
    void video.play().catch(() => undefined);
    // Prepared but never opened: stop drawing after a while.
    const idle = setTimeout(() => { if (!inVideoPip(video)) drop(); }, 30_000);
    parts.current = { canvas, video, timer: setInterval(tick, Math.round(1000 / fps)), idle };
  }, [supported, width, height, fps, drop]);

  const toggle = useCallback(() => {
    if (parts.current && inVideoPip(parts.current.video)) { void leaveVideoPip(parts.current.video); return; }
    prepare();
    const p = parts.current;
    if (!p) { setError("Picture-in-picture isn't available in this browser."); return; }
    if (p.idle) { clearTimeout(p.idle); p.idle = null; }
    const go = () => enterVideoPip(p.video).then(() => { setOn(true); cbs.current.onOpen?.(); }).catch(() => { setError("Picture-in-picture didn't start. Try again."); drop(); });
    if (p.video.readyState >= 1) void go();
    else p.video.addEventListener("loadedmetadata", () => void go(), { once: true });
  }, [prepare, drop]);

  // The small window's own play and pause buttons.
  useEffect(() => {
    if (!on || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler("play", () => cbs.current.onPlay?.());
      ms.setActionHandler("pause", () => cbs.current.onPause?.());
    } catch { return; }
    return () => { try { ms.setActionHandler("play", null); ms.setActionHandler("pause", null); } catch { /* not supported */ } };
  }, [on]);

  return { supported, on, toggle, prepare, error };
}

// The two buttons, round and dark, for the players' corners. Pass `size` to match the buttons beside them.
export function ModeButtons({ pip, full, className = "", size = "h-9 w-9", tone = "bg-black/45 hover:bg-black/65" }: { pip?: ModeState; full?: ModeState; className?: string; size?: string; tone?: string }) {
  if (!pip?.supported && !full?.supported) return null;
  const btn = `grid ${size} place-items-center rounded-full text-white backdrop-blur-sm transition ${tone}`;
  return (
    <div className={`flex items-center gap-1.5 ${className}`} data-screen-modes>
      {pip?.supported && (
        <button type="button" onClick={pip.toggle} aria-pressed={pip.on} aria-label={pip.on ? "Leave picture-in-picture" : "Picture-in-picture"} title={pip.on ? "Leave picture-in-picture" : "Picture-in-picture"} className={btn} data-pip-button>
          <PipIcon on={pip.on} />
        </button>
      )}
      {full?.supported && (
        <button type="button" onClick={full.toggle} aria-pressed={full.on} aria-label={full.on ? "Exit full screen" : "Full screen"} title={full.on ? "Exit full screen" : "Full screen"} className={btn} data-fullscreen-button>
          <FullIcon on={full.on} />
        </button>
      )}
    </div>
  );
}

export function PipIcon({ on, className = "h-[18px] w-[18px]" }: { on?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <rect x="2.5" y="4.5" width="19" height="15" rx="2" />
      {on ? <path d="M15 9l-4 4M11 9.5V13h3.5" /> : <rect x="12" y="11.5" width="7" height="5.5" rx="1" fill="currentColor" stroke="none" />}
    </svg>
  );
}
export function FullIcon({ on, className = "h-[18px] w-[18px]" }: { on?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      {on
        ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
        : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
    </svg>
  );
}

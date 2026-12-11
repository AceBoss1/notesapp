"use client";

// Cloudflare Stream's small player SDK (the one components/cube/CubePlayer.tsx and components/moments/CaptionOverlay.tsx load): it wraps a
// Stream iframe so the page can hear "ended" and play, pause or unmute it. Loaded once; if it's blocked the video still plays, and the
// caller falls back (the swipe feed moves on after the video's length instead).
export type StreamPlayer = {
  currentTime: number; paused: boolean; muted: boolean;
  play: () => Promise<void> | void; pause: () => void;
  addEventListener: (ev: string, fn: () => void) => void; removeEventListener: (ev: string, fn: () => void) => void;
};
type StreamFn = (frame: HTMLIFrameElement) => StreamPlayer;
let sdk: Promise<StreamFn> | null = null;
export function loadStreamSdk(): Promise<StreamFn> {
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

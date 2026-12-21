"use client";

// The original video a layout remix plays next to yours (Adams, 21 Dec 2026): Cloudflare Stream's HLS playlist, played in a hidden
// <video> the studio draws onto its canvas. hls.js (loaded only when a remix needs it) plays it where the browser has Media Source
// (Chrome, Edge, Firefox, Android, iPhone from iOS 17.1); Safari plays the playlist itself otherwise. The element is crossOrigin
// "anonymous", so its picture can be drawn on the canvas and its sound mixed into the recording; if the picture still can't be read
// (an old browser, a network that strips the headers), the studio says so and records Sound only.

export type Original = { el: HTMLVideoElement; durationSec: number; stop: () => void };

export async function loadOriginal(el: HTMLVideoElement, hls: string): Promise<Original> {
  el.crossOrigin = "anonymous";
  el.playsInline = true;
  el.preload = "auto";
  el.muted = false;
  let destroy = () => {};
  const { default: Hls } = await import("hls.js");
  if (Hls.isSupported()) {
    const h = new Hls({ capLevelToPlayerSize: false, maxBufferLength: 30, startLevel: -1 });
    h.loadSource(hls);
    h.attachMedia(el);
    destroy = () => h.destroy();
  } else if (el.canPlayType("application/vnd.apple.mpegurl")) {
    el.src = hls;
  } else {
    throw new Error("This browser can't play the original next to yours. Choose Sound only, or try Chrome or Safari.");
  }
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("The original video didn't load. Check your connection, or choose Sound only.")), 20_000);
    const ok = () => { clearTimeout(t); resolve(); };
    if (el.readyState >= 2) ok();
    else {
      el.addEventListener("loadeddata", ok, { once: true });
      el.addEventListener("error", () => { clearTimeout(t); reject(new Error("The original video didn't load. Choose Sound only, or try again.")); }, { once: true });
    }
  });
  return { el, durationSec: Number.isFinite(el.duration) ? el.duration : 0, stop: () => { el.pause(); destroy(); el.removeAttribute("src"); el.load(); } };
}

// Whether the canvas can still be read after drawing the original on it. A picture from another site without CORS makes the canvas
// "tainted", and a tainted canvas records nothing.
export function canvasReadable(ctx: CanvasRenderingContext2D): boolean {
  try { ctx.getImageData(0, 0, 1, 1); return true; } catch { return false; }
}

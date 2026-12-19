// Picture-in-picture and full screen for every player (Adams, 18 Dec 2026: "enable picture-in-picture also on calls, live, ClockIt-Na
// and NotesDrama... NotesCube already has it", and "go full screen and exit full screen modes should be enabled for users").
//
// NotesCube already had both because its videos play in Cloudflare Stream's own player, which brings its buttons. The others needed
// their own, and each kind of player gets picture-in-picture a different way:
//   a <video> of ours (calls, lives, our own VideoPlayer)    the browser's Picture-in-Picture on that video
//   a Stream video with no controls (ClockIt-Na)             on a computer with Chrome or Edge, a small always-on-top window with the
//                                                            Stream player in it (Document Picture-in-Picture); elsewhere the same
//                                                            video played from its HLS address in a <video> of ours, put in PiP
//   a NotesDrama panel (a picture, the line being said)      the panel drawn on a canvas, streamed into a <video>, put in PiP
// Firefox has no Picture-in-Picture for pages to start (only its own button on videos), so the buttons hide there. Full screen hides
// where the browser can't do it for a page element (iPhone Safari: there a <video> of ours goes full screen in the phone's own player).
//
// The pure parts (addresses, sizes, text wrapping, the caption margin) are tested in tests/screen-modes/screen-modes.test.ts; the rest
// only runs in a browser.

// ── Captions keep off the screen's edges ───────────────────────────────────────────────────────────────────────────────────────
// Adams, 18 Dec 2026: "subtitles should not run screen to screen, it needs some little margin say 10 to 15% off from screen". 12% each
// side, so the lines sit in the middle 76% of the picture. Used by NotesDrama's lines, Moments' captions and the drama PiP window.
// (In the pages the class is written out as px-[12%] or inset-x-[12%], since Tailwind only sees classes spelled out in components/.)
export const CAPTION_SIDE_PCT = 12;
export const captionBox = (width: number) => {
  const side = Math.round((width * CAPTION_SIDE_PCT) / 100);
  return { left: side, width: Math.max(0, width - side * 2) };
};

// ── Stream addresses ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// A Stream player address (lib/media-rules streamPlayer: https://iframe.videodelivery.net/<uid>, or a customer-….cloudflarestream.com
// /<uid>/iframe address) → the video's id, its HLS address (what a <video> plays on Safari, iPhones and Android), and the player address
// with its options (what the small window on a computer shows).
const STREAM_UID = /^[a-f0-9]{32}$/i;
export function streamUid(player: string): string | null {
  let u: URL;
  try { u = new URL(player); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const parts = u.pathname.split("/").filter(Boolean);
  const host = u.hostname.toLowerCase();
  if (host === "iframe.videodelivery.net" || host === "iframe.cloudflarestream.com") return parts[0] && STREAM_UID.test(parts[0]) ? parts[0] : null;
  if (/^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(host)) return parts[0] && STREAM_UID.test(parts[0]) ? parts[0] : null;
  return null;
}
export function streamHls(player: string): string | null {
  const uid = streamUid(player);
  if (!uid) return null;
  const host = new URL(player).hostname.toLowerCase();
  const base = host.startsWith("customer-") ? `https://${host}` : "https://videodelivery.net";
  return `${base}/${uid}/manifest/video.m3u8`;
}
// Stream's player takes a poster only as a full web address: an empty one, or a path on our own site (a live replay's cover is
// /images/…), makes it show "poster value should be a valid encoded URL" instead of the video (Adams, 19 Dec 2026, ClockIt-Na). A path
// is made full with this site's address (origin); anything else is left off, and the player shows the video's first frame.
export function streamPosterUrl(poster: string | undefined, origin?: string): string | undefined {
  const p = String(poster ?? "").trim();
  if (!p) return undefined;
  if (/^https?:\/\/[^\s]+$/i.test(p)) return p;
  if (p.startsWith("/") && !p.startsWith("//") && origin && /^https?:\/\/[^/\s]+$/i.test(origin.replace(/\/$/, ""))) return origin.replace(/\/$/, "") + p;
  return undefined;
}

export function streamPipSrc(player: string, opts: { at?: number; muted?: boolean; poster?: string; origin?: string }): string {
  const q = new URLSearchParams({ autoplay: "true", controls: "true", letterboxColor: "black", preload: "auto" });
  if (opts.muted) q.set("muted", "true");
  const poster = streamPosterUrl(opts.poster, opts.origin);
  if (poster) q.set("poster", poster);
  if (opts.at && opts.at > 1) q.set("startTime", `${Math.floor(opts.at)}s`);
  return `${player}${player.includes("?") ? "&" : "?"}${q}`;
}

// The size of the small window: portrait videos (ClockIt-Na, NotesDrama) stand up, others lie down, and nothing is wider than a third
// of the screen.
export function pipWindowSize(portrait: boolean, screenW: number): { width: number; height: number } {
  const width = Math.round(Math.min(portrait ? 300 : 480, Math.max(200, screenW / 3)));
  return { width, height: Math.round(portrait ? (width * 16) / 9 : (width * 9) / 16) };
}

// Text cut into lines that fit a width, for the canvas (measure = ctx.measureText(t).width). A word too long for a line gets a line of
// its own; at most `max` lines, the last ending in … when there was more.
export function wrapText(text: string, width: number, measure: (t: string) => number, max = 4): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (!line || measure(next) <= width) { line = next; continue; }
    lines.push(line);
    line = w;
  }
  if (line) lines.push(line);
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  let last = kept[max - 1];
  while (last && measure(`${last}…`) > width) last = last.replace(/\s*\S+$/, "");
  kept[max - 1] = `${last || kept[max - 1]}…`;
  return kept;
}

// ── In the browser ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
type WebkitVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
  webkitEnterFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
};
type WebkitDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void; webkitFullscreenEnabled?: boolean };
type WebkitEl = HTMLElement & { webkitRequestFullscreen?: () => void };

export function videoPipSupported(v?: HTMLVideoElement | null): boolean {
  if (typeof document === "undefined") return false;
  if (document.pictureInPictureEnabled && (!v || !v.disablePictureInPicture)) return true;
  const w = (v ?? document.createElement("video")) as WebkitVideo;
  return typeof w.webkitSupportsPresentationMode === "function" && w.webkitSupportsPresentationMode("picture-in-picture");
}
export function inVideoPip(v?: HTMLVideoElement | null): boolean {
  if (!v || typeof document === "undefined") return false;
  return document.pictureInPictureElement === v || (v as WebkitVideo).webkitPresentationMode === "picture-in-picture";
}
export async function enterVideoPip(v: HTMLVideoElement): Promise<void> {
  const w = v as WebkitVideo;
  if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === "function") { await v.requestPictureInPicture(); return; }
  if (typeof w.webkitSetPresentationMode === "function") { w.webkitSetPresentationMode("picture-in-picture"); return; }
  throw new Error("Picture-in-picture isn't available in this browser.");
}
export async function leaveVideoPip(v?: HTMLVideoElement | null): Promise<void> {
  if (typeof document === "undefined") return;
  if (document.pictureInPictureElement) { await document.exitPictureInPicture().catch(() => undefined); return; }
  const w = v as WebkitVideo | null | undefined;
  if (w?.webkitPresentationMode === "picture-in-picture") w.webkitSetPresentationMode?.("inline");
}

// Document Picture-in-Picture (Chrome and Edge on computers): a small always-on-top window that can hold any part of a page.
type DocPip = { requestWindow: (o: { width: number; height: number }) => Promise<Window>; window: Window | null };
const docPip = (): DocPip | null => (typeof window !== "undefined" && "documentPictureInPicture" in window ? (window as unknown as { documentPictureInPicture: DocPip }).documentPictureInPicture : null);
export const docPipSupported = () => !!docPip();
export async function openDocPip(size: { width: number; height: number }): Promise<Window> {
  const d = docPip();
  if (!d) throw new Error("Picture-in-picture isn't available in this browser.");
  if (d.window) d.window.close();
  const win = await d.requestWindow(size);
  const s = win.document.createElement("style");
  s.textContent = "html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}";
  win.document.head.appendChild(s);
  return win;
}

export function fullscreenSupported(el?: HTMLElement | null): boolean {
  if (typeof document === "undefined") return false;
  const d = document as WebkitDoc;
  if (d.fullscreenEnabled || d.webkitFullscreenEnabled) return !el || typeof el.requestFullscreen === "function" || typeof (el as WebkitEl).webkitRequestFullscreen === "function";
  return false;
}
export function fullscreenElement(): Element | null {
  if (typeof document === "undefined") return null;
  const d = document as WebkitDoc;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}
// Full screen for a page element; with no full screen for elements (iPhone Safari), the video goes full screen in the phone's player.
export async function toggleFullscreen(el: HTMLElement | null, video?: HTMLVideoElement | null): Promise<void> {
  const d = document as WebkitDoc;
  if (fullscreenElement()) {
    if (d.exitFullscreen) await d.exitFullscreen().catch(() => undefined); else d.webkitExitFullscreen?.();
    return;
  }
  const e = el as WebkitEl | null;
  if (e && fullscreenSupported(e)) {
    if (e.requestFullscreen) await e.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined); else e.webkitRequestFullscreen?.();
    return;
  }
  (video as WebkitVideo | null | undefined)?.webkitEnterFullscreen?.();
}
export const videoFullscreenOnly = (v?: HTMLVideoElement | null) => !!v && typeof (v as WebkitVideo).webkitEnterFullscreen === "function";

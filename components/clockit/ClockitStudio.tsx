"use client";

import ClockitMark from "./ClockitMark";
import { mayGiveSound, printOfVideo } from "@/lib/sound-print-client";
import { PHOTO_REEL_MAX, PHOTO_SECONDS, PHOTO_SECONDS_DEFAULT, TRANSITIONS, TRANSITION_LABEL, beatCuts, findOnsets, reelCuts, reelFrame, type ReelFrame, type Transition } from "@/lib/photo-reel";
import { useSong } from "@/lib/sounds-client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import EnterPrompt from "@/components/valentine/EnterPrompt";
import BlockedNotice from "@/components/content-checks/BlockedNotice";
import RulesCard from "@/components/content-checks/RulesCard";
import { contentCheckOf, type CheckDetail } from "@/lib/content-checks";
import type { Studio } from "@/lib/media-server";
import { AUDIENCE_LABEL, MEDIA_AUDIENCES, MEDIA_CAPTION_MAX, MEDIA_TITLE_MAX, REMIX_CHOICES, REMIX_KIND_LABEL, REMIX_KIND_NOTE, secondsText, type MediaAudience, type MediaPostView, type RemixKind } from "@/lib/media-rules";
import { canvasReadable, loadOriginal, type Original } from "@/lib/remix-original";
import { LIMIT_TIER_LABEL } from "@/lib/limits";
import { DOWNLOADS_NOTE, MARK_NOTE } from "@/lib/media-mark";
import { loadStudio, mediaApi, sendToStream, videoInfo } from "@/lib/media-client";
import SongPicker, { SongPlayer } from "@/components/media/SongPicker";
import { ClockitGoLiveChip } from "./ClockitLive";
import { SubtitlesBlock, SubtitlesCheck, useSubtitles } from "./ClockitSubtitles";
import {
  CLOCKIT_NAME, CLOCKIT_PATH, FRAME, LOOKS, MIN_SECONDS, RECORDER_TYPES, TEXT_MAX, TEXT_PLACES, TEXT_STYLES, TIMERS,
  STITCH_MAX_SECONDS, clipsTotal, cleanText, coverCrop, extensionOf, lookFilter, nextCorner, recordLimit, remixLimit, remixRects, roomLeft, stitchPart, textY, type LookId, type PipCorner,
  type Rect, type TextPlace, type TextStyleId,
} from "@/lib/clockit";

// 👌 ClockIt-Na studio (/clockit/create), "like new Moments but better" (Adams, 11 Dec 2026). Record in clips (tap to record, tap to
// pause), with a countdown, front or back camera, a look and a line of words drawn into every frame; or upload a video and give it a look
// and words too. Then review it, add a caption, a NotesApp Sound and who can see it, and post. It is a Media video like any other, so the
// NotesApp mark, plan limits, remix, likes, shares and gifts all work the same (docs/CLOCKIT.md).

type Phase = "loading" | "signin" | "closed" | "capture" | "rendering" | "review" | "details" | "subtitles" | "posting" | "done";
type Source = "camera" | "upload" | "photos";
type Remix = { id: string; username: string; kind: string; songId?: string; sound: string; caption: string; cover: string; hls?: string; durationSec?: number };
// A remix's layout (Adams, 21 Dec 2026): the kind, where picture in picture sits, and the original's player when it is showing.
// intro: a Stitch's part of theirs is playing (drawn full frame instead of yours); read live by the frame loop.
type Layout = { kind: RemixKind; corner: PipCorner; original: HTMLVideoElement | null; intro?: { current: boolean }; swap?: boolean };
// What will be posted: a recording made here (from the canvas), or an uploaded file sent as it is.
type Result = { file: File; url: string; durationSec: number; width: number; height: number };
type Upload = { file: File; url: string; durationSec: number; width: number; height: number };
// A photo ClockIt (lib/photo-reel.ts): the photos, and what to draw at one moment of the reel.
type Photo = { url: string; img: HTMLImageElement };
type ReelDraw = { photos: Photo[]; frame: ReelFrame; transition: Transition };

const pickType = () => {
  if (typeof MediaRecorder === "undefined") return null;
  return RECORDER_TYPES.find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) ?? "";
};

// Draws one frame: the picture (filling the frame from the camera, fitted whole from an upload), the look, then the words.
// A remix draws the original too: beside, above or in a corner of yours (lib/clockit.ts remixRects); the look is yours only.
function drawFrame(ctx: CanvasRenderingContext2D, src: HTMLVideoElement | null, o: { cover: boolean; mirror: boolean; look: string; words: string; place: TextPlace; style: TextStyleId }, layout?: Layout, reel?: ReelDraw | null) {
  const W = FRAME.width, H = FRAME.height;
  const rects = layout?.original ? remixRects(layout.kind, W, H, layout.corner, layout.swap) : { you: { x: 0, y: 0, w: W, h: H }, original: null };
  ctx.save();
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  const mine = (r: Rect, round?: number) => drawPicture(ctx, src, r, { cover: o.cover, mirror: o.mirror, filter: lookFilter(o.look), round });
  const theirs = (r: Rect, round?: number) => drawPicture(ctx, layout!.original, r, { cover: true, mirror: false, filter: "none", round });
  // A Stitch: their part fills the frame while it plays, yours the rest of the time.
  if (layout?.kind === "stitch" && layout.intro?.current && layout.original) theirs(rects.you);
  else if (!rects.original || !layout?.original) mine(rects.you);
  else if (layout.kind === "pip") {
    // The one in the corner box goes on top, with a shadow and a white edge (theirs, or yours when swapped).
    const box = layout.swap ? rects.you : rects.original;
    if (layout.swap) theirs(rects.original); else mine(rects.you);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 18; ctx.fillStyle = "#000"; ctx.beginPath(); ctx.roundRect(box.x, box.y, box.w, box.h, 22); ctx.fill(); ctx.restore();
    if (layout.swap) mine(box, 22); else theirs(box, 22);
    ctx.save(); ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 4; ctx.beginPath(); ctx.roundRect(box.x, box.y, box.w, box.h, 22); ctx.stroke(); ctx.restore();
  } else {
    mine(rects.you); theirs(rects.original);
    ctx.save(); ctx.fillStyle = "#000"; if (layout.kind === "side") ctx.fillRect(W / 2 - 2, 0, 4, H); else ctx.fillRect(0, H / 2 - 2, W, 4); ctx.restore();
  }
  const text = cleanText(o.words);
  if (!text) return;
  const st = TEXT_STYLES.find((s) => s.id === o.style) ?? TEXT_STYLES[0];
  ctx.save();
  ctx.font = "800 52px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const lines: string[] = []; let line = "";
  for (const w of text.split(" ")) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > W * 0.82 && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  const lh = 64, y0 = textY(o.place, H) - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => {
    const y = y0 + i * lh;
    if (st.box) { const w = ctx.measureText(l).width + 36; ctx.fillStyle = st.box; ctx.beginPath(); ctx.roundRect((W - w) / 2, y - lh / 2, w, lh, 14); ctx.fill(); }
    else { ctx.shadowColor = "rgba(0,0,0,0.65)"; ctx.shadowBlur = 10; }
    ctx.fillStyle = st.color; ctx.fillText(l, W / 2, y + 2);
    ctx.shadowBlur = 0;
  });
  ctx.restore();
}

// A photo ClockIt's moment: the photo showing (with its slow zoom), and the next one coming in by the transition.
function drawReel(ctx: CanvasRenderingContext2D, r: ReelDraw, filter: string, W: number, H: number) {
  const photo = (k: number, o: { zoom?: number; alpha?: number; dx?: number; sx?: number } = {}) => {
    const img = r.photos[k]?.img; if (!img || !img.naturalWidth) return;
    const z = o.zoom ?? 1, c = coverCrop(img.naturalWidth, img.naturalHeight, W, H);
    ctx.save();
    ctx.globalAlpha = o.alpha ?? 1; ctx.filter = filter;
    ctx.translate(W / 2 + (o.dx ?? 0), H / 2); ctx.scale(z * (o.sx ?? 1), z);
    ctx.drawImage(img, c.x, c.y, c.w, c.h, -W / 2, -H / 2, W, H);
    ctx.restore();
  };
  const f = r.frame;
  if (f.next < 0) { photo(f.i, { zoom: f.zoom }); return; }
  const m = f.mix;
  switch (r.transition) {
    case "slide": photo(f.i, { zoom: f.zoom, dx: -m * W }); photo(f.next, { dx: (1 - m) * W }); break;
    case "zoom": photo(f.i, { zoom: f.zoom }); photo(f.next, { zoom: 1.3 - 0.3 * m, alpha: m }); break;
    case "flip": if (m < 0.5) photo(f.i, { zoom: f.zoom, sx: Math.max(0.01, 1 - 2 * m) }); else photo(f.next, { sx: Math.max(0.01, 2 * m - 1) }); break;
    default: photo(f.i, { zoom: f.zoom }); photo(f.next, { alpha: m }); // fade, and to the beat
  }
}

// One picture into its box: filling it (cut to shape) from a camera or the original, fitted whole from an upload.
function drawPicture(ctx: CanvasRenderingContext2D, v: HTMLVideoElement | null, r: Rect, o: { cover: boolean; mirror: boolean; filter: string; round?: number }) {
  if (!v || v.readyState < 2 || !v.videoWidth) return;
  ctx.save();
  ctx.beginPath();
  if (o.round) ctx.roundRect(r.x, r.y, r.w, r.h, o.round); else ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.filter = o.filter;
  if (o.mirror) { ctx.translate(r.x * 2 + r.w, 0); ctx.scale(-1, 1); }
  const sw = v.videoWidth, sh = v.videoHeight;
  if (o.cover) {
    const c = coverCrop(sw, sh, r.w, r.h);
    ctx.drawImage(v, c.x, c.y, c.w, c.h, r.x, r.y, r.w, r.h);
  } else {
    const scale = Math.min(r.w / sw, r.h / sh), dw = sw * scale, dh = sh * scale;
    ctx.drawImage(v, r.x + (r.w - dw) / 2, r.y + (r.h - dh) / 2, dw, dh);
  }
  ctx.restore();
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-40 ${on ? "bg-crimson" : "bg-white/25"}`}>
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} />
    </button>
  );
}
function Row({ title, sub, children }: { title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-t border-white/10 py-3">
      <div className="min-w-0 flex-1"><p className="font-ui text-[13.5px] font-bold">{title}</p>{sub && <p className="text-xs text-white/60">{sub}</p>}</div>
      {children}
    </div>
  );
}
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const chip = (on: boolean) => `shrink-0 rounded-full px-3 py-1.5 font-ui text-[12.5px] font-bold ${on ? "bg-white text-[#1a0b10]" : "bg-white/15 text-white"}`;

export default function ClockitStudio() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [s, setS] = useState<Studio | null>(null);
  const [closedWhy, setClosedWhy] = useState<"plan" | "week" | "stream" | "error">("error");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  // Remix (?remix=<post>) and "Use this sound" (?song=<id>), as in the Media studio.
  const [remix, setRemix] = useState<Remix | null>(null);
  const [songId, setSongId] = useState("");
  const [caption, setCaption] = useState("");
  const [title, setTitle] = useState(""); // a short title over the description (Adams, 21 Dec 2026)
  // The kind of remix (Adams, 21 Dec 2026: "people should be able to choose the kind of remix they want"): chosen on opening, and
  // again from the chip at the top until the first clip.
  const [kind, setKind] = useState<RemixKind>("sound");
  const [chooser, setChooser] = useState(false);
  const [corner, setCorner] = useState<PipCorner>("top-left");
  // Stitch: where their part starts and how long it is (up to STITCH_MAX_SECONDS); introRef is true while it plays.
  const [stitchFrom, setStitchFrom] = useState(0);
  const [stitchLen, setStitchLen] = useState(STITCH_MAX_SECONDS);
  const introRef = useRef(false);
  // Swap (Adams, 21 Dec 2026): you take their place and they take yours; for a Stitch, yours plays first and theirs after.
  const [swap, setSwap] = useState(false);
  const [intro, setIntro] = useState(false);

  useEffect(() => {
    let q: URLSearchParams | null = null; try { q = new URLSearchParams(window.location.search); } catch { /* no query */ }
    const song = q?.get("song"); if (song) setSongId(song);
    const id = q?.get("remix");
    if (id) fetch(`/api/media/remix?id=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!j?.source) { setNote({ ok: false, text: "That video can't be remixed any more, so this will be a new video of your own." }); return; }
      setRemix(j.source);
      if (j.source.songId) setSongId(j.source.songId);
      if (j.source.hls) { setKind("side"); setChooser(true); }
      setTitle((t) => t || `Remix of @${j.source.username}`.slice(0, MEDIA_TITLE_MAX));
    }).catch(() => {});
    loadStudio().then((st) => {
      setS(st);
      const q2 = st.quota;
      if (!st.streamReady) { setClosedWhy("stream"); setPhase("closed"); }
      else if (q2.videos.limit <= 0) { setClosedWhy("plan"); setPhase("closed"); }
      else if (q2.videos.used >= q2.videos.limit) { setClosedWhy("week"); setPhase("closed"); }
      else setPhase("capture");
    }).catch((e) => {
      if (/sign in/i.test(e instanceof Error ? e.message : "")) setPhase("signin");
      else { setClosedWhy("error"); setPhase("closed"); }
    });
  }, []);

  const planLimit = s ? recordLimit(s.quota.maxVideoSeconds, s.quota.videos.limit) : 0;

  // ── Capture ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const [source, setSource] = useState<Source>("camera");
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [micOn, setMicOn] = useState(true);
  const [look, setLook] = useState<LookId>("none");
  const [words, setWords] = useState("");
  const [place, setPlace] = useState<TextPlace>("bottom");
  const [style, setStyle] = useState<TextStyleId>("label");
  const [timer, setTimer] = useState<number>(0);
  const [sheet, setSheet] = useState<"" | "look" | "words" | "sound">("");
  const [camError, setCamError] = useState("");
  const [clips, setClips] = useState<number[]>([]);
  const [recording, setRecording] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [renderAt, setRenderAt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  const canvas = useRef<HTMLCanvasElement>(null);
  const cam = useRef<HTMLVideoElement>(null);
  const fileVid = useRef<HTMLVideoElement>(null);
  const camStream = useRef<MediaStream | null>(null);
  const micStream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  // One sound mixer for the studio: an upload's sound, the mic and a remix's original are each taken once and routed into the recording.
  const mixer = useRef<{ ctx: AudioContext; dest: MediaStreamAudioDestinationNode; nodes: Map<HTMLMediaElement | MediaStream, AudioNode> } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The latest drawing settings, read by the frame loop without restarting it.
  const opts = useRef({ cover: true, mirror: true, look: "none", words: "", place: "bottom" as TextPlace, style: "label" as TextStyleId, source: "camera" as Source });
  opts.current = { cover: source === "camera", mirror: source === "camera" && facing === "user", look, words, place, style, source };

  // ── The remix's original ────────────────────────────────────────────────────────────────────────────────────────────────────
  // Played from Stream's HLS in an element of its own (made once, so its sound can be taken once), drawn beside, above or in a corner
  // of yours, and its sound mixed into the recording. Sound only plays just its sound, when it has no NotesApp or Original sound to use.
  const origEl = useRef<HTMLVideoElement | null>(null);
  const original = useRef<Original | null>(null);
  const [origState, setOrigState] = useState<"off" | "loading" | "ready" | "failed">("off");
  const wantsOriginal = !!remix?.hls && (kind !== "sound" || !remix.songId);
  const showsOriginal = !!remix?.hls && kind !== "sound" && origState === "ready";
  const layout = useRef<Layout | undefined>(undefined);
  layout.current = showsOriginal ? { kind, corner, original: origEl.current, intro: introRef, swap } : undefined;
  const checked = useRef(false);
  useEffect(() => {
    if (!wantsOriginal || !remix?.hls || original.current || origState === "loading" || origState === "failed") return;
    if (!origEl.current) origEl.current = document.createElement("video");
    setOrigState("loading");
    loadOriginal(origEl.current, remix.hls).then((o) => { original.current = o; o.el.currentTime = 0; setOrigState("ready"); })
      .catch((e) => { setOrigState("failed"); setKind("sound"); setNote({ ok: false, text: e instanceof Error ? e.message : "The original didn't load, so this will be Sound only." }); });
  }, [wantsOriginal, remix?.hls, origState]);
  useEffect(() => () => original.current?.stop(), []);
  // A layout's sound is the original's own, in the video: a NotesApp or Original sound it came with is left off (posting matches the
  // Original sound again from the audio, so its creator keeps the credit). Sound only puts it back.
  useEffect(() => {
    if (!remix?.songId) return;
    if (kind === "sound") setSongId((cur) => cur || remix.songId!);
    else setSongId((cur) => (cur === remix.songId ? "" : cur));
  }, [kind, remix?.songId]);
  const audioMix = () => {
    if (!mixer.current) { const ctx = new AudioContext(); mixer.current = { ctx, dest: ctx.createMediaStreamDestination(), nodes: new Map() }; }
    return mixer.current;
  };
  // Routes just these into the recording (the original is also heard, so you can move to it; headphones keep it out of the mic).
  const routeSound = async (from: (HTMLMediaElement | MediaStream | null | undefined)[]) => {
    const m = audioMix();
    m.nodes.forEach((n) => { try { n.disconnect(m.dest); } catch { /* wasn't connected */ } });
    for (const k of from) {
      if (!k) continue;
      let n = m.nodes.get(k);
      if (!n) {
        n = k instanceof MediaStream ? m.ctx.createMediaStreamSource(k) : m.ctx.createMediaElementSource(k);
        m.nodes.set(k, n);
        if (k === origEl.current) n.connect(m.ctx.destination);
      }
      n.connect(m.dest);
    }
    await m.ctx.resume();
    return m.dest.stream.getAudioTracks();
  };
  const part = stitchPart(stitchFrom, stitchLen, original.current?.durationSec || remix?.durationSec);
  const partRef = useRef(part); partRef.current = part;
  const setIntroOn = (on: boolean) => { introRef.current = on; setIntro(on); };
  const origPlaying = (on: boolean) => {
    const v = original.current?.el; if (!v || !wantsOriginal) return;
    if (kind === "stitch" && !introRef.current) { v.pause(); return; } // a Stitch plays theirs only in its part
    if (on) void v.play().catch(() => {}); else v.pause();
  };
  const origRewind = () => { const v = original.current?.el; setIntroOn(false); if (v) { v.pause(); v.currentTime = kind === "stitch" ? partRef.current.from : 0; } };
  // Starts a Stitch's part of theirs (recording or just previewing); it stops by itself at the part's end.
  const playPart = () => {
    const v = original.current?.el; if (!v) return;
    v.currentTime = partRef.current.from; setIntroOn(true); void v.play().catch(() => {});
  };
  useEffect(() => {
    const v = original.current?.el; if (!v || kind !== "stitch") return;
    const watch = () => { if (introRef.current && v.currentTime >= partRef.current.to - 0.05) { v.pause(); setIntroOn(false); } };
    v.addEventListener("timeupdate", watch);
    const t = setInterval(watch, 50); // timeupdate fires only every 250 ms or so
    return () => { v.removeEventListener("timeupdate", watch); clearInterval(t); };
  }, [kind, origState]);
  // Showing the start of the part while it's being chosen.
  useEffect(() => { const v = original.current?.el; if (kind === "stitch" && v && !introRef.current && clipsRef.current.length === 0) v.currentTime = part.from; }, [kind, part.from, origState]); // eslint-disable-line react-hooks/exhaustive-deps
  // A layout can't run past the original's end.
  // A swapped Stitch adds their part after yours, so yours stops early enough for it to fit.
  const partSec = Math.round((part.to - part.from) * 10) / 10;
  const tail = kind === "stitch" && showsOriginal && (swap || source === "upload") ? partSec : 0;
  const limit = Math.max(tail ? 1 : 0, remixLimit(planLimit, showsOriginal ? kind : "sound", original.current?.durationSec || remix?.durationSec) - Math.ceil(tail));

  const stopTracks = (st: MediaStream | null) => st?.getTracks().forEach((t) => t.stop());

  // The camera (and, separately, the microphone, so flipping the camera keeps the same sound).
  const startCamera = useCallback(async (face: "user" | "environment") => {
    setCamError("");
    stopTracks(camStream.current); camStream.current = null;
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: face, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      camStream.current = st;
      if (cam.current) { cam.current.srcObject = st; await cam.current.play().catch(() => {}); }
    } catch (e) {
      const name = (e as { name?: string })?.name;
      setCamError(name === "NotAllowedError" || name === "SecurityError"
        ? "NotesApp isn't allowed to use your camera. Allow it in your browser's settings for this site, or upload a video instead."
        : "We couldn't start a camera on this device. You can upload a video instead.");
    }
    if (!micStream.current) {
      try { micStream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false }); }
      catch { setMicOn(false); }
    }
  }, []);

  useEffect(() => {
    if (phase !== "capture" || source !== "camera") return;
    if (!navigator.mediaDevices?.getUserMedia) { setCamError("This browser can't record video. You can upload a video instead."); return; }
    void startCamera(facing);
  }, [phase, source, facing, startCamera]);

  // Leaving the camera (or the page) turns it off.
  useEffect(() => { if (phase !== "capture" || source !== "camera") { stopTracks(camStream.current); camStream.current = null; } }, [phase, source]);
  useEffect(() => () => {
    stopTracks(camStream.current); stopTracks(micStream.current);
    try { rec.current?.state !== "inactive" && rec.current?.stop(); } catch { /* already stopped */ }
    void mixer.current?.ctx.close().catch(() => {});
  }, []);

  // The mic can be turned off and on at any time: its track is kept and just muted.
  useEffect(() => { micStream.current?.getAudioTracks().forEach((t) => { t.enabled = micOn; }); }, [micOn, clips.length]);

  // The frame loop: draws the camera or the upload onto the 9:16 canvas while capturing or rendering.
  useEffect(() => {
    if (phase !== "capture" && phase !== "rendering") return;
    let raf = 0;
    const tick = () => {
      const c = canvas.current?.getContext("2d");
      if (c) {
        drawFrame(c, opts.current.source === "camera" ? cam.current : fileVid.current, opts.current, layout.current, reelNow());
        // The first frame with the original on it: if the canvas can't be read any more, it can't be recorded either.
        if (layout.current?.original && layout.current.original.readyState >= 2 && !checked.current) {
          checked.current = true;
          if (!canvasReadable(c)) { setOrigState("failed"); setKind("sound"); setNote({ ok: false, text: "This browser won't let us record the original next to you, so this will be Sound only." }); }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  // Builds a recorder on the canvas, with the given sound.
  const makeRecorder = (audioTracks: MediaStreamTrack[]) => {
    const type = pickType();
    if (type === null || !canvas.current || typeof canvas.current.captureStream !== "function") throw new Error("This browser can't record video. Try Chrome, Safari or Edge, or upload a video instead.");
    const stream = canvas.current.captureStream(FRAME.fps);
    audioTracks.forEach((t) => stream.addTrack(t));
    const r = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 3_000_000, audioBitsPerSecond: 128_000 });
    chunks.current = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    return r;
  };
  const finishRecorder = (r: MediaRecorder, durationSec: number) => new Promise<void>((resolve) => {
    r.onstop = () => {
      const mime = (r.mimeType || "video/webm").split(";")[0];
      const blob = new Blob(chunks.current, { type: mime });
      const file = new File([blob], `clockit.${extensionOf(mime)}`, { type: mime });
      setResult({ file, url: URL.createObjectURL(file), durationSec: Math.max(MIN_SECONDS, Math.round(durationSec * 10) / 10), width: FRAME.width, height: FRAME.height });
      setPhase("review");
      resolve();
    };
    try { r.stop(); } catch { resolve(); }
  });

  // Recording in clips: tap to record, tap again to pause; the clips add up to the plan's longest video.
  const clipsRef = useRef<number[]>([]);
  clipsRef.current = clips;
  const begin = async () => {
    try {
      if (!rec.current) {
        // With the original playing, the mic and its sound are mixed; otherwise the mic goes in as it is.
        const tracks = wantsOriginal && original.current ? await routeSound([micStream.current, original.current.el]) : micStream.current?.getAudioTracks() ?? [];
        rec.current = makeRecorder(tracks); rec.current.start(1000);
      } else rec.current.resume();
      if (kind === "stitch" && showsOriginal && !swap && clipsRef.current.length === 0) playPart(); // theirs first, then yours
      else origPlaying(true);
      setChooser(false);
      setClips((c) => [...c, 0]); setRecording(true); setNote(null);
    } catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't start recording." }); }
  };
  const pauseRec = () => { try { rec.current?.pause(); } catch { /* not recording */ } origPlaying(false); setRecording(false); };
  const next = async () => {
    pauseRec();
    if (!rec.current || clipsTotal(clipsRef.current) < MIN_SECONDS) return;
    const r = rec.current; rec.current = null;
    if (tail && swap) {
      // A swapped Stitch: their part goes on the end.
      try { r.resume(); } catch { /* not paused */ }
      playPart();
      await new Promise<void>((resolve) => { const t = setInterval(() => { if (!introRef.current) { clearInterval(t); resolve(); } }, 50); });
    }
    await finishRecorder(r, clipsTotal(clipsRef.current) + (swap ? tail : 0));
  };
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => {
      setClips((c) => { const n = [...c]; n[n.length - 1] = (n[n.length - 1] ?? 0) + 0.1; return n; });
    }, 100);
    return () => clearInterval(t);
  }, [recording]);
  // At the plan's longest video, recording stops and the review opens.
  useEffect(() => { if (recording && limit > 0 && roomLeft(clips, limit) <= 0) void next(); }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => { if (countdown === 1) void begin(); setCountdown(countdown - 1); }, 1000);
    return () => clearTimeout(t);
  }, [countdown]); // eslint-disable-line react-hooks/exhaustive-deps
  const recordButton = () => {
    if (countdown) { setCountdown(0); return; }
    if (recording) { if (introRef.current) return; pauseRec(); return; } // their part plays through
    if (limit > 0 && roomLeft(clips, limit) <= 0) return;
    if (timer > 0) setCountdown(timer); else void begin();
  };
  const startOver = () => {
    if (rec.current) { rec.current.onstop = null; try { rec.current.stop(); } catch { /* stopped */ } rec.current = null; }
    chunks.current = []; setClips([]); setRecording(false); setCountdown(0); origRewind();
    if (result && result.url !== upload?.url) URL.revokeObjectURL(result.url);
    setResult(null); setNote(null); setPhase("capture");
  };

  // Uploading: a video from the device, checked against the plan's longest video; a look or words are drawn in by playing it through once.
  const chooseFile = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("video/")) { setNote({ ok: false, text: "Choose a video (MP4, WebM or MOV)." }); return; }
    videoInfo(f).then((info) => {
      if (info.durationSec > limit + 0.5) { setNote({ ok: false, text: `That video is ${secondsText(Math.round(info.durationSec))} long. ${limit < planLimit ? `The original is ${secondsText(limit)}, so a ${REMIX_KIND_LABEL[kind].toLowerCase()} remix can be up to that` : `Your plan allows up to ${secondsText(limit)} per video`}, so trim it first.` }); return; }
      if (upload) URL.revokeObjectURL(upload.url);
      const url = URL.createObjectURL(f);
      setUpload({ file: f, url, ...info }); setNote(null);
    }).catch((e) => setNote({ ok: false, text: e instanceof Error ? e.message : "That video can't be read." }));
  };
  // The upload's preview plays (silently, round and round) under the look and words; the video element is new each time the capture opens.
  useEffect(() => {
    const v = fileVid.current; if (phase !== "capture" || !v || !upload) return;
    if (v.src !== upload.url) v.src = upload.url;
    v.muted = true; v.loop = true; void v.play().catch(() => {});
  }, [upload, phase]);

  // ── Photos (approved mockups 15 and 16) ──────────────────────────────────────────────────────────────────────────────────────
  // One photo or up to PHOTO_REEL_MAX, each for a few seconds with a slow zoom and a transition, over the chosen NotesApp sound. The
  // preview plays round and round; Next records it (in real time) as an ordinary video with the song in it.
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [each, setEach] = useState<number>(PHOTO_SECONDS_DEFAULT);
  const [transition, setTransition] = useState<Transition>("fade");
  const [onsets, setOnsets] = useState<number[]>([]);
  const [reelInfo, setReelInfo] = useState<{ cuts: number[]; songIn: boolean } | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const song = useSong(songId || undefined);
  const songBuf = useRef<{ id: string; buf: AudioBuffer } | null>(null);
  const baseCuts = reelCuts(photos.length, each, Math.max(MIN_SECONDS, planLimit || 60));
  const cuts = transition === "beat" && photos.length > 1 ? beatCuts(baseCuts, onsets) : baseCuts;
  const reelRef = useRef({ photos, cuts, transition, start: 0, at: -1 });
  reelRef.current = { ...reelRef.current, photos, cuts, transition };
  // What the frame loop draws for photos: the preview's own clock, or the render's time (at >= 0).
  function reelNow(): ReelDraw | null {
    const r = reelRef.current;
    if (opts.current.source !== "photos" || !r.photos.length) return null;
    const total = r.cuts[r.cuts.length - 1];
    const t = r.at >= 0 ? r.at : ((performance.now() - r.start) / 1000) % total;
    return { photos: r.photos, frame: reelFrame(t, r.cuts), transition: r.transition };
  }
  const choosePhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = PHOTO_REEL_MAX - photos.length;
    const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, room);
    if (!list.length) { setNote({ ok: false, text: room ? "Choose photos (JPEG, PNG or WebP)." : `Up to ${PHOTO_REEL_MAX} photos.` }); return; }
    const loaded = await Promise.all(list.map((f) => new Promise<Photo | null>((resolve) => {
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => resolve({ url, img }); img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    })));
    const ok = loaded.filter((x): x is Photo => !!x);
    setPhotos((cur) => [...cur, ...ok]); reelRef.current.start = performance.now();
    setNote(files.length > room ? { ok: false, text: `Up to ${PHOTO_REEL_MAX} photos: the first ${room} were added.` } : null);
  };
  const movePhoto = (i: number) => setPhotos((cur) => { if (i <= 0) return cur; const n = [...cur]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; });
  const dropPhoto = (i: number) => setPhotos((cur) => { URL.revokeObjectURL(cur[i].url); return cur.filter((_, k) => k !== i); });
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  // The song itself, for its beats and for putting it into the video. A song that can't be fetched here still goes on the post, played
  // beside the video as on any other.
  const songBuffer = async (): Promise<AudioBuffer | null> => {
    if (!song) return null;
    if (songBuf.current?.id === song.id) return songBuf.current.buf;
    try {
      const data = await (await fetch(song.src)).arrayBuffer();
      const buf = await audioMix().ctx.decodeAudioData(data);
      songBuf.current = { id: song.id, buf };
      return buf;
    } catch { return null; }
  };
  useEffect(() => {
    if (transition !== "beat" || !song || source !== "photos") { setOnsets([]); return; }
    let on = true;
    void songBuffer().then((buf) => {
      if (!on || !buf) return;
      const from = Math.floor(song.hook * buf.sampleRate), len = Math.floor(Math.min(buf.duration - song.hook, 70) * buf.sampleRate);
      setOnsets(findOnsets(buf.getChannelData(0).subarray(from, from + Math.max(0, len)), buf.sampleRate));
    });
    return () => { on = false; };
  }, [transition, song?.id, source]); // eslint-disable-line react-hooks/exhaustive-deps
  const takePhotos = async () => {
    if (!photos.length) return;
    const total = cuts[cuts.length - 1];
    try {
      const buf = await songBuffer();
      const m = audioMix();
      let node: AudioBufferSourceNode | null = null;
      const tracks: MediaStreamTrack[] = [];
      if (buf && song) {
        m.nodes.forEach((n) => { try { n.disconnect(m.dest); } catch { /* wasn't connected */ } });
        node = m.ctx.createBufferSource(); node.buffer = buf;
        const gain = m.ctx.createGain(); gain.gain.value = 0.9;
        node.connect(gain); gain.connect(m.dest); gain.connect(m.ctx.destination);
        await m.ctx.resume();
        tracks.push(...m.dest.stream.getAudioTracks());
      }
      const r = makeRecorder(tracks);
      setPhase("rendering"); setRenderAt(0);
      reelRef.current.at = 0;
      const t0 = performance.now();
      r.start(1000);
      node?.start(0, Math.min(song?.hook ?? 0, Math.max(0, (buf?.duration ?? 0) - total)));
      await new Promise<void>((resolve) => {
        const t = setInterval(() => {
          const at = (performance.now() - t0) / 1000;
          reelRef.current.at = Math.min(at, total);
          setRenderAt(Math.min(1, at / total));
          if (at >= total) { clearInterval(t); resolve(); }
        }, 30);
      });
      try { node?.stop(); } catch { /* already stopped */ }
      reelRef.current.at = -1;
      setReelInfo({ cuts, songIn: !!node });
      await finishRecorder(r, total);
    } catch (e) {
      reelRef.current.at = -1;
      setPhase("capture");
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't make the photo ClockIt." });
    }
  };

  const takeUpload = async () => {
    if (!upload) return;
    // Nothing to draw in: the file goes up as it is (best quality, and no waiting).
    if (look === "none" && !cleanText(words) && !wantsOriginal) {
      setResult({ file: upload.file, url: upload.url, durationSec: upload.durationSec, width: upload.width, height: upload.height });
      setPhase("review"); return;
    }
    const v = fileVid.current; if (!v) return;
    try {
      // The upload's sound (and a remix's original, playing alongside from its start) go into the recording.
      const r = makeRecorder(await routeSound([v, wantsOriginal ? original.current?.el : null]));
      setPhase("rendering"); setRenderAt(0); setChooser(false);
      v.pause(); v.loop = false; v.muted = false; v.currentTime = 0; origRewind();
      const ontime = () => setRenderAt(v.duration ? v.currentTime / v.duration : 0);
      v.addEventListener("timeupdate", ontime);
      const waitPart = () => new Promise<void>((resolve) => { const t = setInterval(() => { if (!introRef.current) { clearInterval(t); resolve(); } }, 50); });
      if (kind === "stitch" && showsOriginal && swap) {
        // Swapped: the upload, then their part.
        await new Promise<void>((resolve) => { v.onended = () => resolve(); r.start(1000); void v.play(); });
        playPart(); await waitPart();
      } else if (kind === "stitch" && showsOriginal) {
        // Theirs first (the canvas draws it while introRef is on), then the upload from its start.
        r.start(1000); playPart();
        await waitPart();
        await new Promise<void>((resolve) => { v.onended = () => resolve(); void v.play(); });
      } else await new Promise<void>((resolve) => { v.onended = () => resolve(); r.start(1000); void v.play(); origPlaying(true); });
      origPlaying(false);
      v.removeEventListener("timeupdate", ontime); v.onended = null;
      await finishRecorder(r, upload.durationSec + (kind === "stitch" && showsOriginal ? partSec : 0));
    } catch (e) {
      setPhase("capture"); origRewind();
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't add the look and words. You can post it without them." });
    }
  };

  // ── Details and posting ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const [audience, setAudience] = useState<MediaAudience>("everyone");
  const [sw, setSw] = useState({ allowComments: true, allowShares: true, allowGifts: true, allowDownloads: false });
  const [progress, setProgress] = useState(0);
  const [blocked, setBlocked] = useState<CheckDetail | null>(null);
  const [posted, setPosted] = useState<MediaPostView | null>(null);
  // Subtitles (the Moments captions): written from the video's sound once the details screen opens, checked before posting.
  const subs = useSubtitles(result?.file ?? null, phase === "details" || phase === "subtitles" || phase === "posting");

  const post = async () => {
    if (!result) return;
    setPhase("posting"); setNote(null); setBlocked(null); setProgress(0);
    try {
      const f = result.file;
      // Its own sound's print (Original sounds), read while the video uploads.
      const printing = mayGiveSound({ songId, audience, allowShares: sw.allowShares }) ? printOfVideo(f) : Promise.resolve({});
      const up = await mediaApi<{ uploadId: string; uploadURL: string }>("/api/media/video", {
        // A remix showing the original gets the corner mark only (its centre logo is already in the original's part).
        body: { durationSec: result.durationSec, width: result.width, height: result.height, size: f.size, name: f.name, ...(remix && showsOriginal ? { remixKind: kind } : {}) }, signedIn: true,
      });
      await sendToStream(up.uploadURL, f, setProgress);
      const r = await mediaApi<{ post: MediaPostView }>("/api/media/posts", {
        body: { kind: "video", videoUploadId: up.uploadId, caption, ...(title.trim() ? { title } : {}), audience, ...sw, pinned: false, ...(songId ? { songId } : {}), ...(remix ? { remixOf: remix.id, remixKind: showsOriginal ? kind : "sound" } : {}), ...(reelInfo && source === "photos" ? { reel: reelInfo } : {}), ...(subs.captions ? { captions: subs.captions } : {}), ...(await printing) },
        signedIn: true,
      });
      setPosted(r.post); setPhase("done");
    } catch (e) {
      setPhase("details");
      const d = contentCheckOf(e);
      if (d) setBlocked(d);
      else setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't post that. Try again." });
    }
  };
  const another = () => {
    if (result && result.url !== upload?.url) URL.revokeObjectURL(result.url);
    if (upload) URL.revokeObjectURL(upload.url);
    setResult(null); setUpload(null); setClips([]); setReelInfo(null); setCaption(""); setRemix(null); setWords(""); setLook("none"); setPosted(null); setNote(null);
    setS((cur) => (cur ? { ...cur, quota: { ...cur.quota, videos: { ...cur.quota.videos, used: cur.quota.videos.used + 1 } } } : cur));
    const q = s?.quota;
    if (q && q.videos.used + 1 >= q.videos.limit) { setClosedWhy("week"); setPhase("closed"); } else setPhase("capture");
  };

  // ── Screens ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const shell = (children: React.ReactNode, scroll = false) => (
    <div className="fixed inset-0 z-[90] flex justify-center bg-black text-white">
      <div className={`relative h-full w-full max-w-[520px] ${scroll ? "overflow-y-auto" : "overflow-hidden"}`}>{children}</div>
    </div>
  );
  // solid: on the post screen the form scrolls under it, so it is solid black there (Adams's screenshot, 21 Dec 2026: "Caption" showed
  // through "Post your ClockIt").
  const top = (title: string, back?: () => void, solid = false) => (
    <div className={`sticky top-0 z-10 flex items-center gap-3 px-4 pb-3 pt-[max(env(safe-area-inset-top),12px)] ${solid ? "bg-black" : "bg-gradient-to-b from-black/80 to-transparent"}`}>
      {back ? <button type="button" onClick={back} className="rounded-full bg-white/15 px-3 py-1.5 font-ui text-sm font-bold">‹ Back</button>
        : <Link href={CLOCKIT_PATH} className="rounded-full bg-white/15 px-3 py-1.5 font-ui text-sm font-bold" aria-label={`Close and go to ${CLOCKIT_NAME}`}>✕</Link>}
      <p className="min-w-0 flex-1 truncate font-ui text-[15px] font-extrabold">{title}</p>
      {!back && <Link href="/profile/analytics?tab=adshare&kind=clockit" className="rounded-full bg-white/15 px-3 py-1.5 font-ui text-sm font-bold">Analytics</Link>}
    </div>
  );

  if (phase === "loading") return shell(<p className="grid h-full place-items-center text-sm text-white/70">Opening the studio…</p>);
  if (phase === "signin") return shell(
    <div className="grid h-full place-items-center p-6 text-center">
      <div>
        <ClockitMark className="mx-auto h-14 w-14" />
        <p className="mt-3 font-ui text-lg font-extrabold">Sign in to make a ClockIt</p>
        <p className="mt-1 text-sm text-white/70">Your videos post to your Media and show in {CLOCKIT_NAME}.</p>
        <Link href={`/login?next=${encodeURIComponent("/clockit/create")}`} className="mt-5 inline-block rounded-full bg-crimson px-6 py-3 font-ui font-bold">Sign in</Link>
      </div>
    </div>,
  );
  if (phase === "closed") {
    const q = s?.quota;
    const text = closedWhy === "plan" ? "Making videos comes with a paid plan. Every plan can still watch, like, share and remix on ClockIt-Na."
      : closedWhy === "week" ? `You've posted ${q?.videos.used ?? 0} of ${q?.videos.limit ?? 0} videos this week. More open up on Monday, or with a bigger plan.`
      : closedWhy === "stream" ? "Video posting isn't switched on just now. Try again later."
      : "We couldn't open the studio. Check your connection and try again.";
    return shell(
      <div className="grid h-full place-items-center p-6 text-center">
        <div>
          <ClockitMark className="mx-auto h-14 w-14" />
          <p className="mt-3 font-ui text-lg font-extrabold">Make a ClockIt</p>
          <p className="mt-1 text-sm text-white/75">{text}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {(closedWhy === "plan" || closedWhy === "week") && <Link href="/pricing" className="rounded-full bg-crimson px-5 py-2.5 font-ui font-bold">See plans</Link>}
            <Link href={CLOCKIT_PATH} className="rounded-full bg-white/15 px-5 py-2.5 font-ui font-bold">Watch {CLOCKIT_NAME}</Link>
          </div>
        </div>
      </div>,
    );
  }

  if (phase === "done") return shell(
    <div className="grid h-full place-items-center p-6 text-center">
      <div>
        <ClockitMark className="mx-auto h-20 w-20" />
        <p className="mt-3 font-ui text-xl font-extrabold">Posted</p>
        <p className="mx-auto mt-2 max-w-xs text-sm text-white/75">
          {posted?.status === "ready" ? `Your video is live on your Media and in ${CLOCKIT_NAME}.` : `Cloudflare is adding the NotesApp mark, usually within a minute. Then your video shows on your Media and in ${CLOCKIT_NAME}.`}
        </p>
        {posted && <EnterPrompt kind="clockit" id={posted.id} text={`${posted.title ?? ""} ${posted.caption}`} />}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href={CLOCKIT_PATH} className="rounded-full bg-crimson px-5 py-2.5 font-ui font-bold">Watch {CLOCKIT_NAME}</Link>
          <Link href="/profile/media" className="rounded-full bg-white/15 px-5 py-2.5 font-ui font-bold">My Media</Link>
          <button type="button" onClick={another} className="rounded-full bg-white/15 px-5 py-2.5 font-ui font-bold">Make another</button>
        </div>
      </div>
    </div>,
  );

  if ((phase === "review" || phase === "details" || phase === "subtitles" || phase === "posting") && result && s) {
    if (phase === "subtitles") return shell(
      <div className="flex h-full flex-col">
        {top("Check your subtitles", () => setPhase("details"))}
        <div className="min-h-0 flex-1"><SubtitlesCheck subs={subs} url={result.url} onDone={() => setPhase("details")} /></div>
      </div>,
    );
    if (phase === "review") return shell(
      <>
        <video src={result.url} controls autoPlay loop playsInline className="absolute inset-0 h-full w-full bg-black object-contain" />
        <div className="absolute inset-x-0 top-0">{top("Your ClockIt", startOver)}</div>
        {songId && !reelInfo?.songIn && <SongPlayer songId={songId} under />}
        <div className="absolute inset-x-0 bottom-0 flex gap-2 bg-gradient-to-t from-black/90 to-transparent p-4 pb-[max(env(safe-area-inset-bottom),16px)]">
          <button type="button" onClick={startOver} className="flex-1 rounded-full bg-white/15 py-3 font-ui font-bold">Start over</button>
          <button type="button" onClick={() => setPhase("details")} className="flex-1 rounded-full bg-crimson py-3 font-ui font-bold">Next</button>
        </div>
      </>,
    );
    const q = s.quota;
    const busy = phase === "posting";
    return shell(
      <>
        {top("Post your ClockIt", busy ? undefined : () => setPhase("review"), true)}
        <div className="px-4 pb-10">
          <div className="flex gap-3">
            <video src={result.url} muted playsInline className="h-[150px] w-[84px] shrink-0 rounded-xl bg-white/10 object-cover" />
            <div className="min-w-0 flex-1">
              <label htmlFor="clockit-title" className="font-ui text-[12.5px] font-bold">Title</label>
              <input id="clockit-title" maxLength={MEDIA_TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="A short title"
                className="mt-1 w-full rounded-2xl border border-white/15 bg-white/10 px-3 py-2 text-sm font-semibold text-white outline-none placeholder:text-white/45 focus:border-white/50" />
              <label htmlFor="clockit-caption" className="mt-2 block font-ui text-[12.5px] font-bold">Description</label>
              <textarea id="clockit-caption" rows={3} maxLength={MEDIA_CAPTION_MAX} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Say what it is. #hashtags and @mentions work."
                className="mt-1 w-full rounded-2xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/45 focus:border-white/50" />
            </div>
          </div>
          {remix && (
            <div className="mt-3 flex items-center gap-3 rounded-2xl bg-white/10 p-3">
              {remix.cover ? <img src={remix.cover} alt="" className="h-14 w-10 shrink-0 rounded-lg object-cover" /> : <span className="grid h-14 w-10 shrink-0 place-items-center rounded-lg bg-white/10" aria-hidden>🎞</span>}
              <span className="min-w-0 flex-1 text-sm">
                <b className="block font-ui">Remixing @{remix.username}&apos;s video</b>
                <span className="block truncate text-xs text-white/65">{showsOriginal ? `${REMIX_KIND_LABEL[kind]} · links back to theirs` : remix.songId ? `With its sound: ${remix.sound}` : "Your take links back to theirs"}</span>
              </span>
              <button type="button" onClick={() => setRemix(null)} className="shrink-0 text-xs underline">Not a remix</button>
            </div>
          )}
          <p className="mt-4 font-ui text-[12.5px] font-bold">Sound</p>
          {reelInfo?.songIn ? <p className="mt-1 rounded-2xl bg-white/10 px-3 py-2.5 text-sm">♫ {song ? `${song.title} · ${song.artist}` : "Your song"} is in your photo ClockIt.</p> : (<>
          <SongPicker value={songId} onChange={setSongId} dark />
          <p className="mt-1 text-xs text-white/60">{songId ? "The song plays softly under your video's own sound." : "Add a NotesApp Sound, free to use on #NotesApp."}</p>
          </>)}

          <SubtitlesBlock subs={subs} onCheck={() => setPhase("subtitles")} />

          <p className="mt-4 font-ui text-[12.5px] font-bold">Who can see it</p>
          <div className="mt-1.5 inline-flex gap-0.5 rounded-full bg-white/10 p-[3px]" role="radiogroup" aria-label="Who can see it">
            {MEDIA_AUDIENCES.map((a) => (
              <button key={a} type="button" role="radio" aria-checked={audience === a} onClick={() => setAudience(a)}
                className={`rounded-full px-3 py-1.5 font-ui text-[12.5px] font-bold ${audience === a ? "bg-white text-crimson" : "text-white/75"}`}>{AUDIENCE_LABEL[a]}</button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-white/60">{audience === "everyone" ? `Can be picked for For you and Trending in ${CLOCKIT_NAME}.` : `Shows in ${CLOCKIT_NAME} only to your ${audience}, from your profile and Following.`}</p>
          {s.teen && <p className="mt-2 text-xs text-white/60">Teen mode: your videos are shown only to people who follow each other with you, and stay out of For you and Trending. Shares, gifts and downloads stay off.</p>}

          <div className="mt-3">
            <Row title="Comments" sub="People who can see it can comment. Every comment is checked first."><Switch label="Comments" on={sw.allowComments} onChange={(v) => setSw({ ...sw, allowComments: v })} /></Row>
            <Row title="Allow shares and remixes" sub={!songId && audience === "everyone" ? "Others can share it and make their own take. Your own sound also goes to NotesApp Sounds as an Original sound, credited to you, so others can use just the audio." : "Others can share it and make their own take"}><Switch label="Allow shares and remixes" disabled={s.teen} on={sw.allowShares && !s.teen} onChange={(v) => setSw({ ...sw, allowShares: v })} /></Row>
            <Row title="Gifts" sub="Paid to you after a 7-day hold"><Switch label="Gifts" disabled={s.teen} on={sw.allowGifts && !s.teen} onChange={(v) => setSw({ ...sw, allowGifts: v })} /></Row>
            <Row title="Allow downloads" sub={`Off unless you turn it on. ${DOWNLOADS_NOTE}`}><Switch label="Allow downloads" disabled={s.teen} on={sw.allowDownloads && !s.teen} onChange={(v) => setSw({ ...sw, allowDownloads: v })} /></Row>
          </div>
          <p className="mt-3 flex gap-2 rounded-2xl bg-white/10 px-3.5 py-2.5 text-[12.5px]"><span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-crimson font-ui text-[9px] font-extrabold">na</span><span>{MARK_NOTE}</span></p>
          <p className="mt-2 text-xs text-white/60">{LIMIT_TIER_LABEL[s.tier]} plan: {q.videos.used} of {q.videos.limit} videos used this week (resets Monday).</p>
          {note && <p className={`mt-3 text-sm ${note.ok ? "text-emerald-300" : "text-red-300"}`} role="status">{note.text}</p>}
          {blocked && <div className="mt-3 text-ink"><BlockedNotice detail={blocked} onClose={() => setBlocked(null)} /></div>}
          <button type="button" disabled={busy || (subs.want && !!subs.writing)} onClick={post} className="mt-4 w-full rounded-full bg-crimson py-3.5 font-ui text-[15px] font-bold disabled:opacity-70">
            {busy ? `Posting… ${Math.round(progress * 100)}%` : subs.want && subs.writing ? "Writing subtitles…" : `Post to ${CLOCKIT_NAME}`}
          </button>
          <p className="mt-2 text-center text-xs text-white/55">It also goes on your Media.</p>
          <div className="mt-5 text-ink"><RulesCard /></div>
        </div>
      </>,
      true,
    );
  }

  // Capture (and rendering an upload).
  const total = clipsTotal(clips);
  const rendering = phase === "rendering";
  const haveClips = clips.length > 0;
  return shell(
    <>
      <video ref={cam} muted playsInline className="hidden" />
      <video ref={fileVid} playsInline className="hidden" />
      <canvas ref={canvas} width={FRAME.width} height={FRAME.height} className="absolute inset-0 h-full w-full object-contain" aria-label="Camera preview" />
      {songId && <SongPlayer songId={songId} paused={!recording && !(source === "photos" && photos.length > 0 && !rendering)} under={source !== "photos"} />}

      <div className="absolute inset-x-0 top-0">
        {top(remix ? `Remix @${remix.username}` : `Make a ClockIt`)}
        {limit > 0 && source === "camera" && (
          <div className="mx-4 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-white/20" aria-label={`${Math.round(total)} of ${limit} seconds recorded`}>
            {clips.map((c, i) => <span key={i} className="h-full bg-crimson" style={{ width: `${(c / limit) * 100}%` }} />)}
          </div>
        )}
        {remix?.hls && !haveClips && !rendering && (
          <div className="mt-2 flex justify-center">
            <button type="button" onClick={() => setChooser(true)} aria-haspopup="dialog" className="rounded-full bg-black/55 px-3.5 py-1.5 font-ui text-[13px] font-bold backdrop-blur">
              {REMIX_KIND_LABEL[kind]} ▾
            </button>
          </div>
        )}
        {!haveClips && !rendering && (
          <div className="mt-3 flex justify-center gap-1">
            {((remix ? ["camera", "upload"] : ["camera", "upload", "photos"]) as Source[]).map((m) => (
              <button key={m} type="button" onClick={() => { setSource(m); setNote(null); reelRef.current.start = performance.now(); }} className={chip(source === m)}>{m === "camera" ? "Record" : m === "upload" ? "Upload" : "Photos"}</button>
            ))}
            {/* LIVE (v0.255.0): Notes Live's Go live setup, for whoever may go live. */}
            <ClockitGoLiveChip className={chip(false)} />
          </div>
        )}
      </div>

      {/* Tools on the right. */}
      {!rendering && (
        <div className="absolute right-3 top-28 flex flex-col gap-3 text-center font-ui text-[11px] font-bold">
          {source === "camera" && <button type="button" disabled={recording} onClick={() => setFacing(facing === "user" ? "environment" : "user")} className="disabled:opacity-40"><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">⟲</span>Flip</button>}
          {showsOriginal && <button type="button" disabled={recording || haveClips} aria-pressed={swap} onClick={() => setSwap(!swap)} className="disabled:opacity-40"><span className={`mx-auto grid h-11 w-11 place-items-center rounded-full text-lg ${swap ? "bg-white text-crimson" : "bg-black/45"}`} aria-hidden>⇄</span>Swap</button>}
          {showsOriginal && kind === "pip" && <button type="button" disabled={recording} onClick={() => setCorner(nextCorner(corner))} className="disabled:opacity-40"><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg" aria-hidden>⇱</span>Move</button>}
          <button type="button" onClick={() => setSheet(sheet === "look" ? "" : "look")}><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">✨</span>Look</button>
          <button type="button" onClick={() => setSheet(sheet === "words" ? "" : "words")}><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">Aa</span>Words</button>
          <button type="button" onClick={() => setSheet(sheet === "sound" ? "" : "sound")}><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">♫</span>Sound</button>
          {source === "camera" && <button type="button" onClick={() => setTimer(TIMERS[(TIMERS.indexOf(timer as (typeof TIMERS)[number]) + 1) % TIMERS.length])}><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-sm">{timer ? `${timer}s` : "⏱"}</span>Timer</button>}
          {source === "camera" && <button type="button" aria-pressed={micOn} onClick={() => setMicOn(!micOn)} disabled={!micStream.current} className="disabled:opacity-40"><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">{micOn ? "🎙" : "🔇"}</span>{micOn ? "Mic on" : "Mic off"}</button>}
        </div>
      )}

      {origState === "loading" && kind !== "sound" && <p className="absolute inset-x-6 top-1/2 rounded-2xl bg-black/70 p-3 text-center text-sm" role="status">Loading @{remix?.username}&apos;s video…</p>}
      {chooser && remix && !rendering && (
        <RemixChooser remix={remix} kind={kind} onPick={setKind} onDone={() => setChooser(false)} />
      )}
      {countdown > 0 && <p className="absolute inset-0 grid place-items-center font-ui text-8xl font-extrabold drop-shadow-lg" aria-live="assertive">{countdown}</p>}
      {camError && source === "camera" && <p className="absolute inset-x-6 top-1/3 rounded-2xl bg-black/70 p-4 text-center text-sm">{camError}</p>}
      {source === "photos" && !rendering && (
        <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => { void choosePhotos(e.target.files); e.target.value = ""; }} />
      )}
      {source === "photos" && !photos.length && !rendering && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <div>
            <button type="button" onClick={() => photoInput.current?.click()} className="rounded-full bg-crimson px-6 py-3 font-ui font-bold">Choose photos</button>
            <p className="mt-2 text-xs text-white/65">One photo or up to {PHOTO_REEL_MAX}, with a sound (♫ Sound on the right) and a transition between them.</p>
          </div>
        </div>
      )}
      {source === "photos" && photos.length > 0 && !rendering && !sheet && (
        <div className="absolute inset-x-0 bottom-[7.5rem] mx-3 rounded-3xl bg-black/70 p-3 backdrop-blur" data-photo-reel>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {photos.map((ph, i) => (
              <div key={ph.url} className="relative shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <button type="button" onClick={() => movePhoto(i)} title={i ? "Move earlier" : undefined} aria-label={`Photo ${i + 1}${i ? ": move earlier" : ""}`}><img src={ph.url} alt="" className="h-14 w-10 rounded-lg object-cover" /></button>
                <button type="button" onClick={() => dropPhoto(i)} aria-label={`Remove photo ${i + 1}`} className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-black text-[10px]">✕</button>
              </div>
            ))}
            {photos.length < PHOTO_REEL_MAX && <button type="button" onClick={() => photoInput.current?.click()} aria-label="Add photos" className="grid h-14 w-10 shrink-0 place-items-center rounded-lg border border-dashed border-white/40 text-lg">+</button>}
          </div>
          {photos.length > 1 && (<>
            <p className="mt-2 font-ui text-[11px] font-bold text-white/75">Transition</p>
            <div className="mt-1 flex gap-1.5 overflow-x-auto" role="radiogroup" aria-label="Transition">
              {TRANSITIONS.map((t) => <button key={t} type="button" role="radio" aria-checked={transition === t} disabled={t === "beat" && !songId} onClick={() => setTransition(t)} className={`${chip(transition === t)} disabled:opacity-40`}>{TRANSITION_LABEL[t]}</button>)}
            </div>
            <div className="mt-2 flex items-center gap-1.5" role="radiogroup" aria-label="Each photo shows for">
              <span className="font-ui text-[11px] font-bold text-white/75">Each</span>
              {PHOTO_SECONDS.map((sec) => <button key={sec} type="button" role="radio" aria-checked={each === sec} onClick={() => setEach(sec)} className={chip(each === sec)}>{sec}s</button>)}
              <span className="ml-auto text-[11px] text-white/65">{photos.length} photos · {Math.round(cuts[cuts.length - 1])}s</span>
            </div>
          </>)}
          {!songId && <p className="mt-2 text-[11px] text-white/65">Tap ♫ Sound to add a song.</p>}
          <p className="mt-1 text-[11px] text-white/50">Tap a photo to move it earlier.</p>
        </div>
      )}
      {source === "upload" && !upload && !rendering && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <div>
            <input ref={fileInput} type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" onClick={() => fileInput.current?.click()} className="rounded-full bg-crimson px-6 py-3 font-ui font-bold">Choose a video</button>
            <p className="mt-2 text-xs text-white/65">Up to {secondsText(limit)}. Tall (9:16) videos fill the screen best.</p>
          </div>
        </div>
      )}
      {rendering && (
        <div className="absolute inset-x-6 top-1/3 rounded-2xl bg-black/75 p-4 text-center text-sm" role="status">
          <p className="font-ui font-bold">{source === "photos" ? "Making your photo ClockIt…" : "Adding your look and words…"} {Math.round(renderAt * 100)}%</p>
          <p className="mt-1 text-xs text-white/65">{source === "photos" ? "It plays through once as it's made, so keep this screen open." : "This plays your video through once, so keep this screen open."}</p>
        </div>
      )}

      {/* Stitch (approved mockup 12): which part of theirs, up to 5 seconds, and a preview of it. */}
      {kind === "stitch" && showsOriginal && !haveClips && !recording && !rendering && !sheet && !chooser && (
        <div className="absolute inset-x-0 bottom-36 mx-3 rounded-3xl bg-black/75 p-3.5 backdrop-blur" data-stitch-part>
          <p className="text-center font-ui text-[12.5px] font-bold">Their part: {mmss(part.from)} to {mmss(part.to)} · {partSec}s {swap ? "after yours" : "before yours"}</p>
          <label className="mt-2 flex items-center gap-2 text-xs text-white/75">Starts
            <input type="range" min={0} max={Math.max(0, Math.floor((original.current?.durationSec || remix?.durationSec || 0) - 1))} step={0.5} value={part.from}
              onChange={(e) => setStitchFrom(Number(e.target.value))} className="flex-1 accent-[#e5122f]" aria-label="Where their part starts" />
          </label>
          <label className="mt-1 flex items-center gap-2 text-xs text-white/75">Length
            <input type="range" min={1} max={STITCH_MAX_SECONDS} step={0.5} value={partSec} onChange={(e) => setStitchLen(Number(e.target.value))} className="flex-1 accent-[#e5122f]" aria-label="How long their part is" />
          </label>
          <button type="button" onClick={() => (intro ? origRewind() : playPart())} className="mx-auto mt-2 block rounded-full bg-white/15 px-4 py-1.5 font-ui text-xs font-bold">{intro ? "■ Stop" : "▶ Preview their part"}</button>
        </div>
      )}

      {/* Stitch (approved mockup 12): which part of theirs, up to 5 seconds, and a preview of it. */}
      {kind === "stitch" && showsOriginal && !haveClips && !recording && !rendering && !sheet && !chooser && (
        <div className="absolute inset-x-0 bottom-36 mx-3 rounded-3xl bg-black/75 p-3.5 backdrop-blur" data-stitch-part>
          <p className="text-center font-ui text-[12.5px] font-bold">Their part: {mmss(part.from)} to {mmss(part.to)} · {partSec}s {swap ? "after yours" : "before yours"}</p>
          <label className="mt-2 flex items-center gap-2 text-xs text-white/75">Starts
            <input type="range" min={0} max={Math.max(0, Math.floor((original.current?.durationSec || remix?.durationSec || 0) - 1))} step={0.5} value={part.from}
              onChange={(e) => setStitchFrom(Number(e.target.value))} className="flex-1 accent-[#e5122f]" aria-label="Where their part starts" />
          </label>
          <label className="mt-1 flex items-center gap-2 text-xs text-white/75">Length
            <input type="range" min={1} max={STITCH_MAX_SECONDS} step={0.5} value={partSec} onChange={(e) => setStitchLen(Number(e.target.value))} className="flex-1 accent-[#e5122f]" aria-label="How long their part is" />
          </label>
          <button type="button" onClick={() => (intro ? origRewind() : playPart())} className="mx-auto mt-2 block rounded-full bg-white/15 px-4 py-1.5 font-ui text-xs font-bold">{intro ? "■ Stop" : "▶ Preview their part"}</button>
        </div>
      )}

      {/* The sheets: look, words, sound. */}
      {sheet && !rendering && (
        <div className="absolute inset-x-0 bottom-36 mx-3 rounded-3xl bg-black/80 p-4 backdrop-blur">
          {sheet === "look" && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Look">
              {LOOKS.map((l) => <button key={l.id} type="button" role="radio" aria-checked={look === l.id} onClick={() => setLook(l.id)} className={chip(look === l.id)}>{l.label}</button>)}
            </div>
          )}
          {sheet === "words" && (
            <div>
              <label htmlFor="clockit-words" className="font-ui text-[12.5px] font-bold">Words on your video</label>
              <input id="clockit-words" value={words} maxLength={TEXT_MAX} onChange={(e) => setWords(e.target.value)} placeholder="A short line, drawn on every frame"
                className="mt-1 w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-sm text-white outline-none placeholder:text-white/45" />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {TEXT_STYLES.map((t) => <button key={t.id} type="button" onClick={() => setStyle(t.id)} className={chip(style === t.id)}>{t.label}</button>)}
                <span className="w-2" />
                {TEXT_PLACES.map((p) => <button key={p} type="button" onClick={() => setPlace(p)} className={chip(place === p)}>{p[0].toUpperCase() + p.slice(1)}</button>)}
              </div>
            </div>
          )}
          {sheet === "sound" && (
            <div>
              <SongPicker value={songId} onChange={setSongId} dark />
              <p className="mt-1.5 text-xs text-white/65">{source === "camera" ? "The song plays while you record so you can move to it, and it's added to your post. Use headphones, or turn the mic off, so it isn't heard twice." : "The song plays softly under your video's own sound."}</p>
            </div>
          )}
          <button type="button" onClick={() => setSheet("")} className="mt-3 w-full rounded-full bg-white/15 py-2 font-ui text-sm font-bold">Done</button>
        </div>
      )}

      {note && <p className="absolute inset-x-6 bottom-40 rounded-2xl bg-black/75 p-3 text-center text-sm text-red-200" role="status">{note.text}</p>}

      {/* The record button, or Next for an upload. */}
      {!rendering && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-8 bg-gradient-to-t from-black/80 to-transparent px-6 pb-[max(env(safe-area-inset-bottom),20px)] pt-8">
          {source === "camera" ? (
            <>
              <button type="button" onClick={startOver} disabled={!haveClips || recording} className="w-16 font-ui text-sm font-bold disabled:opacity-0">Start over</button>
              <button type="button" onClick={recordButton} disabled={!!camError} aria-label={recording ? "Pause recording" : countdown ? "Cancel countdown" : "Record"}
                className="grid h-20 w-20 place-items-center rounded-full border-4 border-white disabled:opacity-40">
                <span className={`block bg-crimson transition-all ${recording ? "h-7 w-7 rounded-md" : "h-14 w-14 rounded-full"}`} />
              </button>
              <button type="button" onClick={() => void next()} disabled={total < MIN_SECONDS || countdown > 0} className="w-16 rounded-full bg-crimson py-2 font-ui text-sm font-bold disabled:opacity-0">Next</button>
            </>
          ) : source === "photos" ? (
            photos.length ? (
              <div className="flex w-full gap-2">
                <button type="button" onClick={() => { photos.forEach((p) => URL.revokeObjectURL(p.url)); setPhotos([]); }} className="flex-1 rounded-full bg-white/15 py-3 font-ui font-bold">Start over</button>
                <button type="button" onClick={() => void takePhotos()} className="flex-1 rounded-full bg-crimson py-3 font-ui font-bold">Next</button>
              </div>
            ) : null
          ) : upload ? (
            <div className="flex w-full gap-2">
              <button type="button" onClick={() => { URL.revokeObjectURL(upload.url); setUpload(null); }} className="flex-1 rounded-full bg-white/15 py-3 font-ui font-bold">Choose another</button>
              <button type="button" onClick={() => void takeUpload()} className="flex-1 rounded-full bg-crimson py-3 font-ui font-bold">Next</button>
            </div>
          ) : null}
        </div>
      )}
      {source === "camera" && limit > 0 && <p className="absolute bottom-[calc(max(env(safe-area-inset-bottom),20px)+92px)] inset-x-0 text-center font-ui text-xs font-bold text-white/80">{haveClips ? `${total.toFixed(1)}s of ${limit}s` : `Tap to record, tap to pause · up to ${secondsText(limit)}`}</p>}
    </>,
  );
}

// Choosing the kind of remix (Adams's mockup 5, 21 Dec 2026): side by side, top and bottom, picture in picture or sound only. Every kind
// links back to the original and adds to its remix count.
function RemixChooser({ remix, kind, onPick, onDone }: { remix: Remix; kind: RemixKind; onPick: (k: RemixKind) => void; onDone: () => void }) {
  const icon = (k: RemixKind) => {
    const a = "absolute bg-crimson", b = "absolute bg-white/35";
    return (
      <span className="relative h-14 w-10 shrink-0 overflow-hidden rounded-lg bg-white/10" aria-hidden>
        {k === "side" && <><span className={`${a} inset-y-0 left-0 w-1/2`} /><span className={`${b} inset-y-0 right-0 w-[calc(50%-2px)]`} /></>}
        {k === "stack" && <><span className={`${a} inset-x-0 top-0 h-1/2`} /><span className={`${b} inset-x-0 bottom-0 h-[calc(50%-2px)]`} /></>}
        {k === "pip" && <><span className={`${b} inset-0`} /><span className={`${a} right-1 top-1.5 h-5 w-3 rounded-sm`} /></>}
        {k === "sound" && <span className="absolute inset-0 grid place-items-center text-lg text-white">♫</span>}
        {k === "stitch" && <><span className={`${a} inset-y-0 left-0 w-[35%]`} /><span className={`${b} inset-y-0 right-0 w-[calc(65%-2px)]`} /></>}
      </span>
    );
  };
  return (
    <div className="absolute inset-0 z-20 overflow-y-auto bg-black/90 px-4 pb-8 pt-[max(env(safe-area-inset-top),14px)] backdrop-blur" role="dialog" aria-label={`Remix @${remix.username}`}>
      <button type="button" onClick={onDone} className="font-ui text-[17px] font-extrabold">‹ Remix @{remix.username}</button>
      <div className="mt-4 space-y-2.5" role="radiogroup" aria-label="Kind of remix">
        {REMIX_CHOICES.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => onPick(k)}
            className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left ${kind === k ? "border-crimson-bright bg-crimson/25" : "border-white/10 bg-white/5"}`}>
            {icon(k)}
            <span className="min-w-0"><b className="block font-ui text-[14.5px]">{REMIX_KIND_LABEL[k]}</b><span className="block text-xs text-white/60">{REMIX_KIND_NOTE[k]}</span></span>
          </button>
        ))}
      </div>
      <p className="mt-3 rounded-2xl border border-dashed border-white/15 p-3 text-xs text-white/60">Every kind links back to @{remix.username}&apos;s video and adds to its remix count. <b>Swap</b> (on the right) puts you in their place: on the left or on top, in the corner, or first in a Stitch. Uploading a clip instead of recording works for every kind.</p>
      <button type="button" onClick={onDone} className="mx-auto mt-4 block rounded-full bg-crimson px-6 py-2.5 font-ui font-bold">Continue</button>
    </div>
  );
}


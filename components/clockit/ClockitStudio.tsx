"use client";

import { mayGiveSound, printOfVideo } from "@/lib/sound-print-client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import BlockedNotice from "@/components/content-checks/BlockedNotice";
import RulesCard from "@/components/content-checks/RulesCard";
import { contentCheckOf, type CheckDetail } from "@/lib/content-checks";
import type { Studio } from "@/lib/media-server";
import { AUDIENCE_LABEL, MEDIA_AUDIENCES, MEDIA_CAPTION_MAX, MEDIA_TITLE_MAX, secondsText, type MediaAudience, type MediaPostView } from "@/lib/media-rules";
import { LIMIT_TIER_LABEL } from "@/lib/limits";
import { DOWNLOADS_NOTE, MARK_NOTE } from "@/lib/media-mark";
import { loadStudio, mediaApi, sendToStream, videoInfo } from "@/lib/media-client";
import SongPicker, { SongPlayer } from "@/components/media/SongPicker";
import { ClockitGoLiveChip } from "./ClockitLive";
import { SubtitlesBlock, SubtitlesCheck, useSubtitles } from "./ClockitSubtitles";
import {
  CLOCKIT_EMOJI, CLOCKIT_NAME, CLOCKIT_PATH, FRAME, LOOKS, MIN_SECONDS, RECORDER_TYPES, TEXT_MAX, TEXT_PLACES, TEXT_STYLES, TIMERS,
  clipsTotal, cleanText, extensionOf, lookFilter, recordLimit, roomLeft, textY, type LookId, type TextPlace, type TextStyleId,
} from "@/lib/clockit";

// 👌 ClockIt-Na studio (/clockit/create), "like new Moments but better" (Adams, 11 Dec 2026). Record in clips (tap to record, tap to
// pause), with a countdown, front or back camera, a look and a line of words drawn into every frame; or upload a video and give it a look
// and words too. Then review it, add a caption, a NotesApp Sound and who can see it, and post. It is a Media video like any other, so the
// NotesApp mark, plan limits, remix, likes, shares and gifts all work the same (docs/CLOCKIT.md).

type Phase = "loading" | "signin" | "closed" | "capture" | "rendering" | "review" | "details" | "subtitles" | "posting" | "done";
type Source = "camera" | "upload";
type Remix = { id: string; username: string; kind: string; songId?: string; sound: string; caption: string; cover: string };
// What will be posted: a recording made here (from the canvas), or an uploaded file sent as it is.
type Result = { file: File; url: string; durationSec: number; width: number; height: number };
type Upload = { file: File; url: string; durationSec: number; width: number; height: number };

const pickType = () => {
  if (typeof MediaRecorder === "undefined") return null;
  return RECORDER_TYPES.find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) ?? "";
};

// Draws one frame: the picture (filling the frame from the camera, fitted whole from an upload), the look, then the words.
function drawFrame(ctx: CanvasRenderingContext2D, src: HTMLVideoElement | null, o: { cover: boolean; mirror: boolean; look: string; words: string; place: TextPlace; style: TextStyleId }) {
  const W = FRAME.width, H = FRAME.height;
  ctx.save();
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  if (src && src.readyState >= 2 && src.videoWidth) {
    const sw = src.videoWidth, sh = src.videoHeight;
    const scale = o.cover ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
    const dw = sw * scale, dh = sh * scale;
    ctx.filter = lookFilter(o.look);
    if (o.mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }
  ctx.restore();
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

  useEffect(() => {
    let q: URLSearchParams | null = null; try { q = new URLSearchParams(window.location.search); } catch { /* no query */ }
    const song = q?.get("song"); if (song) setSongId(song);
    const id = q?.get("remix");
    if (id) fetch(`/api/media/remix?id=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!j?.source) { setNote({ ok: false, text: "That video can't be remixed any more, so this will be a new video of your own." }); return; }
      setRemix(j.source);
      if (j.source.songId) setSongId(j.source.songId);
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

  const limit = s ? recordLimit(s.quota.maxVideoSeconds, s.quota.videos.limit) : 0;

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
  const audio = useRef<{ ctx: AudioContext; dest: MediaStreamAudioDestinationNode; el: HTMLVideoElement } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The latest drawing settings, read by the frame loop without restarting it.
  const opts = useRef({ cover: true, mirror: true, look: "none", words: "", place: "bottom" as TextPlace, style: "label" as TextStyleId, source: "camera" as Source });
  opts.current = { cover: source === "camera", mirror: source === "camera" && facing === "user", look, words, place, style, source };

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
    void audio.current?.ctx.close().catch(() => {});
  }, []);

  // The mic can be turned off and on at any time: its track is kept and just muted.
  useEffect(() => { micStream.current?.getAudioTracks().forEach((t) => { t.enabled = micOn; }); }, [micOn, clips.length]);

  // The frame loop: draws the camera or the upload onto the 9:16 canvas while capturing or rendering.
  useEffect(() => {
    if (phase !== "capture" && phase !== "rendering") return;
    let raf = 0;
    const tick = () => {
      const c = canvas.current?.getContext("2d");
      if (c) drawFrame(c, opts.current.source === "camera" ? cam.current : fileVid.current, opts.current);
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
  const begin = () => {
    try {
      if (!rec.current) { rec.current = makeRecorder(micStream.current?.getAudioTracks() ?? []); rec.current.start(1000); }
      else rec.current.resume();
      setClips((c) => [...c, 0]); setRecording(true); setNote(null);
    } catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't start recording." }); }
  };
  const pauseRec = () => { try { rec.current?.pause(); } catch { /* not recording */ } setRecording(false); };
  const next = async () => {
    pauseRec();
    if (!rec.current || clipsTotal(clipsRef.current) < MIN_SECONDS) return;
    const r = rec.current; rec.current = null;
    await finishRecorder(r, clipsTotal(clipsRef.current));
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
    const t = setTimeout(() => { if (countdown === 1) begin(); setCountdown(countdown - 1); }, 1000);
    return () => clearTimeout(t);
  }, [countdown]); // eslint-disable-line react-hooks/exhaustive-deps
  const recordButton = () => {
    if (countdown) { setCountdown(0); return; }
    if (recording) { pauseRec(); return; }
    if (limit > 0 && roomLeft(clips, limit) <= 0) return;
    if (timer > 0) setCountdown(timer); else begin();
  };
  const startOver = () => {
    if (rec.current) { rec.current.onstop = null; try { rec.current.stop(); } catch { /* stopped */ } rec.current = null; }
    chunks.current = []; setClips([]); setRecording(false); setCountdown(0);
    if (result && result.url !== upload?.url) URL.revokeObjectURL(result.url);
    setResult(null); setNote(null); setPhase("capture");
  };

  // Uploading: a video from the device, checked against the plan's longest video; a look or words are drawn in by playing it through once.
  const chooseFile = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("video/")) { setNote({ ok: false, text: "Choose a video (MP4, WebM or MOV)." }); return; }
    videoInfo(f).then((info) => {
      if (info.durationSec > limit + 0.5) { setNote({ ok: false, text: `That video is ${secondsText(Math.round(info.durationSec))} long. Your plan allows up to ${secondsText(limit)} per video, so trim it first.` }); return; }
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

  const takeUpload = async () => {
    if (!upload) return;
    // Nothing to draw in: the file goes up as it is (best quality, and no waiting).
    if (look === "none" && !cleanText(words)) {
      setResult({ file: upload.file, url: upload.url, durationSec: upload.durationSec, width: upload.width, height: upload.height });
      setPhase("review"); return;
    }
    const v = fileVid.current; if (!v) return;
    try {
      // An element's sound can be taken only once, so a new element (after Start over) gets a new audio graph.
      if (audio.current?.el !== v) {
        void audio.current?.ctx.close().catch(() => {});
        const ctx = new AudioContext();
        const node = ctx.createMediaElementSource(v);
        const dest = ctx.createMediaStreamDestination();
        node.connect(dest);
        audio.current = { ctx, dest, el: v };
      }
      await audio.current.ctx.resume();
      const r = makeRecorder(audio.current.dest.stream.getAudioTracks());
      setPhase("rendering"); setRenderAt(0);
      v.pause(); v.loop = false; v.muted = false; v.currentTime = 0;
      const ontime = () => setRenderAt(v.duration ? v.currentTime / v.duration : 0);
      v.addEventListener("timeupdate", ontime);
      await new Promise<void>((resolve) => { v.onended = () => resolve(); r.start(1000); void v.play(); });
      v.removeEventListener("timeupdate", ontime); v.onended = null;
      await finishRecorder(r, upload.durationSec);
    } catch (e) {
      setPhase("capture");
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
        body: { durationSec: result.durationSec, width: result.width, height: result.height, size: f.size, name: f.name }, signedIn: true,
      });
      await sendToStream(up.uploadURL, f, setProgress);
      const r = await mediaApi<{ post: MediaPostView }>("/api/media/posts", {
        body: { kind: "video", videoUploadId: up.uploadId, caption, ...(title.trim() ? { title } : {}), audience, ...sw, pinned: false, ...(songId ? { songId } : {}), ...(remix ? { remixOf: remix.id, remixKind: "sound" } : {}), ...(subs.captions ? { captions: subs.captions } : {}), ...(await printing) },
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
    setResult(null); setUpload(null); setClips([]); setCaption(""); setRemix(null); setWords(""); setLook("none"); setPosted(null); setNote(null);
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
        <p className="text-4xl" aria-hidden>{CLOCKIT_EMOJI}</p>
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
          <p className="text-4xl" aria-hidden>{CLOCKIT_EMOJI}</p>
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
        <p className="text-5xl" aria-hidden>{CLOCKIT_EMOJI}</p>
        <p className="mt-3 font-ui text-xl font-extrabold">Posted</p>
        <p className="mx-auto mt-2 max-w-xs text-sm text-white/75">
          {posted?.status === "ready" ? `Your video is live on your Media and in ${CLOCKIT_NAME}.` : `Cloudflare is adding the NotesApp mark, usually within a minute. Then your video shows on your Media and in ${CLOCKIT_NAME}.`}
        </p>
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
        {songId && <SongPlayer songId={songId} under />}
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
                <span className="block truncate text-xs text-white/65">{remix.songId ? `With its sound: ${remix.sound}` : "Your take links back to theirs"}</span>
              </span>
              <button type="button" onClick={() => setRemix(null)} className="shrink-0 text-xs underline">Not a remix</button>
            </div>
          )}
          <p className="mt-4 font-ui text-[12.5px] font-bold">Sound</p>
          <SongPicker value={songId} onChange={setSongId} dark />
          <p className="mt-1 text-xs text-white/60">{songId ? "The song plays softly under your video's own sound." : "Add a NotesApp Sound, free to use on #NotesApp."}</p>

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
      {songId && <SongPlayer songId={songId} paused={!recording} under />}

      <div className="absolute inset-x-0 top-0">
        {top(remix ? `Remix @${remix.username}` : `Make a ClockIt`)}
        {limit > 0 && source === "camera" && (
          <div className="mx-4 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-white/20" aria-label={`${Math.round(total)} of ${limit} seconds recorded`}>
            {clips.map((c, i) => <span key={i} className="h-full bg-crimson" style={{ width: `${(c / limit) * 100}%` }} />)}
          </div>
        )}
        {!haveClips && !rendering && (
          <div className="mt-3 flex justify-center gap-1">
            {(["camera", "upload"] as Source[]).map((m) => (
              <button key={m} type="button" onClick={() => { setSource(m); setNote(null); }} className={chip(source === m)}>{m === "camera" ? "Record" : "Upload"}</button>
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
          <button type="button" onClick={() => setSheet(sheet === "look" ? "" : "look")}><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">✨</span>Look</button>
          <button type="button" onClick={() => setSheet(sheet === "words" ? "" : "words")}><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">Aa</span>Words</button>
          <button type="button" onClick={() => setSheet(sheet === "sound" ? "" : "sound")}><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">♫</span>Sound</button>
          {source === "camera" && <button type="button" onClick={() => setTimer(TIMERS[(TIMERS.indexOf(timer as (typeof TIMERS)[number]) + 1) % TIMERS.length])}><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-sm">{timer ? `${timer}s` : "⏱"}</span>Timer</button>}
          {source === "camera" && <button type="button" aria-pressed={micOn} onClick={() => setMicOn(!micOn)} disabled={!micStream.current} className="disabled:opacity-40"><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-black/45 text-lg">{micOn ? "🎙" : "🔇"}</span>{micOn ? "Mic on" : "Mic off"}</button>}
        </div>
      )}

      {countdown > 0 && <p className="absolute inset-0 grid place-items-center font-ui text-8xl font-extrabold drop-shadow-lg" aria-live="assertive">{countdown}</p>}
      {camError && source === "camera" && <p className="absolute inset-x-6 top-1/3 rounded-2xl bg-black/70 p-4 text-center text-sm">{camError}</p>}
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
          <p className="font-ui font-bold">Adding your look and words… {Math.round(renderAt * 100)}%</p>
          <p className="mt-1 text-xs text-white/65">This plays your video through once, so keep this screen open.</p>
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

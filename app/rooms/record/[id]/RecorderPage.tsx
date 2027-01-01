"use client";

import { useEffect, useRef, useState } from "react";
import ProgramFrame from "@/components/studio/ProgramFrame";
import type { StudioState } from "@/lib/studio";
import { reelAt } from "@/lib/studio-moments";
import { sizesFor, type ViewSize } from "@/lib/picture-size";

// The recorder page (lib/live-recording-server.ts, docs/RECORDER.md). Run by the room recorder service in headless Chromium, never on a
// phone. With its room token it joins the relay as a silent, receive-only participant (the server allows only pull, answer and close),
// mixes the stage's microphones into one sound, and draws the picture on a canvas: the cameras that are up (Live mode puts each camera up
// as its own track, pulled with video: true; the host's fills the frame, side by side when speakers' are up too), otherwise the room's
// poster image, otherwise a title card. It is never a listener (no heartbeat, no people/ doc), so it's in no count and costs no video
// minutes. Two MediaRecorders run: "stage" (picture and sound) and "audio" (sound only, for
// transcripts). Every ~10 seconds each hands its chunk to the service through window.recorderChunk (exposed by Playwright), which signs
// and uploads it. When the room ends, or the service calls window.recorderStop(), both stop, the last chunks go, and
// window.recorderDone({ hadVideo, seconds }) tells the service to finalize.

type Pull = { uid: string; key: string };
type State = { crops?: Record<string, import("@/lib/studio-crew").Crop>; live: boolean; mode: string; title: string; communityName: string; hostName: string; hostUid: string; poster: string; stage: { uid: string; name: string; avatar?: string; sub?: string; badge?: boolean }[]; pro?: boolean; studio?: StudioState | null; pulls: Pull[]; videoPulls: Pull[]; sharp?: boolean };
type RelayRes = { offer?: RTCSessionDescriptionInit | null; renegotiate?: boolean; tracks?: { uid: string; mid: string; kind?: "video"; two?: true }[] };
declare global {
  interface Window {
    recorderChunk?: (file: "stage" | "audio", seq: number, base64: string) => Promise<void>;
    recorderEvent?: (type: string, detail: string) => Promise<void>;
    recorderDone?: (info: { hadVideo: boolean; seconds: number }) => Promise<void>;
    recorderStop?: () => void;
  }
}
const CHUNK_MS = 10_000;
// The live goes out as it happens (Facebook, YouTube, the crowd page): the service adds ?ms=1000, and the page draws 25 pictures a second,
// at a higher quality, and hands over a second at a time.
const LIVE_FPS = 25, FILE_FPS = 5;
// What goes out is this whole page, 1280×720, captured as a tab: the studio's picture with its graphics (ProgramFrame) while the studio is on,
// the canvas below otherwise, and the sound of clips too. Where the browser can't capture the tab, the canvas alone goes out, as before.
const goingOut = () => { const ms = Number(new URLSearchParams(window.location.search).get("ms")); return ms >= 500 && ms < CHUNK_MS ? ms : 0; };
const toBase64 = async (b: Blob) => { const bytes = new Uint8Array(await b.arrayBuffer()); let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

export default function RecorderPage({ roomId, token }: { roomId: string; token: string }) {
  const [line, setLine] = useState("Starting…");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [out, setOut] = useState(false);
  const [view, setView] = useState<State | null>(null);
  const [videos, setVideos] = useState<Record<string, MediaStream>>({});
  useEffect(() => {
    let over = false;
    const ms = goingOut(), goesOut = ms > 0;
    const chunkMs = ms || CHUNK_MS, fps = goesOut ? LIVE_FPS : FILE_FPS;
    setOut(goesOut);
    const showVideos = () => { if (goesOut) setVideos(Object.fromEntries([...cams].map(([u, v]) => [u, v.srcObject as MediaStream]))); };
    const call = async <T,>(body: Record<string, unknown>): Promise<T> => {
      const r = await fetch("/api/rooms/recorder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, ...body }), cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `failed (${r.status})`);
      return j as T;
    };
    const event = (type: string, detail = "") => { void window.recorderEvent?.(type, detail).catch(() => {}); setLine(`${type} ${detail}`); };

    // Sound: every stage microphone into one mix.
    const ctx = new AudioContext();
    const mixOut = ctx.createMediaStreamDestination();
    const silent = ctx.createConstantSource(); silent.offset.value = 0; silent.connect(mixOut); silent.start(); // keeps the track alive with nobody talking
    const mics = ctx.createGain(); mics.connect(mixOut); // everyone's microphones, off while quiet hours play (lib/studio-moments.ts)
    const sources = new Map<string, MediaStreamAudioSourceNode>();
    // Picture: 1280×720, a few frames a second (a still picture most of the time; full rate while there's video).
    const canvas = canvasRef.current!; canvas.width = 1280; canvas.height = 720;
    const g = canvas.getContext("2d")!;
    const cams = new Map<string, HTMLVideoElement>(); // uid → their camera, while it's up
    let hadVideo = false, state: State | null = null;
    const poster = new Image(); poster.crossOrigin = "anonymous"; let posterSrc = "";
    const draw = () => {
      g.fillStyle = "#1A1210"; g.fillRect(0, 0, 1280, 720);
      // The host first, then speakers in stage order; each gets an equal slice of the width.
      const order = state ? [state.hostUid, ...state.stage.map((x) => x.uid).filter((u) => u !== state!.hostUid)] : [...cams.keys()];
      const live = order.map((u) => cams.get(u)).filter((v): v is HTMLVideoElement => !!v && v.videoWidth > 0);
      if (live.length) {
        const slot = 1280 / live.length;
        live.forEach((v, i) => {
          const k = Math.min(slot / v.videoWidth, 720 / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
          g.drawImage(v, i * slot + (slot - w) / 2, (720 - h) / 2, w, h);
        });
      } else if (posterSrc && poster.complete && poster.naturalWidth) {
        const k = Math.min(1280 / poster.naturalWidth, 720 / poster.naturalHeight), w = poster.naturalWidth * k, h = poster.naturalHeight * k;
        g.drawImage(poster, (1280 - w) / 2, (720 - h) / 2, w, h);
      } else if (state) {
        g.fillStyle = "#7A0328"; g.fillRect(0, 0, 1280, 720);
        g.fillStyle = "#F6EFE6"; g.textAlign = "center";
        g.font = "600 28px sans-serif"; g.fillText(state.communityName.toUpperCase(), 640, 260);
        g.font = "700 56px serif"; g.fillText(state.title.slice(0, 48), 640, 350);
        g.font = "400 28px sans-serif"; g.fillText(state.stage.map((s) => s.name).join(" · ").slice(0, 80), 640, 430);
      }
    };
    const drawTimer = setInterval(draw, 1000 / fps);
    const mixedTrack = mixOut.stream.getAudioTracks()[0];
    const audioStream = new MediaStream([mixedTrack]);
    let tab: MediaStream | null = null;
    // Resolves with this tab's own picture and sound, or null.
    const captureTab = () => new Promise<MediaStream | null>((res) => {
      if (!navigator.mediaDevices?.getDisplayMedia) return res(null);
      const late = setTimeout(() => res(null), 12_000);
      window.addEventListener("pointerdown", () => {
        const opts = { video: { width: 1280, height: 720, frameRate: LIVE_FPS, cursor: "never" }, audio: true, preferCurrentTab: true, selfBrowserSurface: "include" } as DisplayMediaStreamOptions;
        navigator.mediaDevices.getDisplayMedia(opts).then((s) => { clearTimeout(late); res(s); }, (e) => { clearTimeout(late); event("tab-capture-failed", String(e)); res(null); });
      }, { once: true });
      event("tap");
    });
    // Starting the capture can change the window: wait until the picture really is 1280×720 (the service resizes the window on "fit").
    const rightSize = async (stream: MediaStream) => {
      const v = document.createElement("video"); v.muted = true; v.srcObject = stream; void v.play().catch(() => {});
      let right = 0;
      for (let i = 0; i < 20 && right < 3 && !over; i++) {
        const ok = v.videoWidth === 1280 && v.videoHeight === 720 && window.innerHeight === 720;
        right = ok ? right + 1 : 0;
        if (!ok && i % 2 === 0) event("fit", `${v.videoWidth}x${v.videoHeight}`);
        await new Promise((r) => setTimeout(r, 250));
      }
      if (right < 3) event("picture-size", `${v.videoWidth}x${v.videoHeight}`);
      v.srcObject = null;
    };
    const pick = (types: string[]) => types.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const make = (picture: MediaStream) => ({
      stage: new MediaRecorder(new MediaStream([...picture.getVideoTracks(), mixedTrack]), { mimeType: pick(["video/webm;codecs=vp8,opus", "video/webm"]), videoBitsPerSecond: goesOut ? (new URLSearchParams(window.location.search).get("sharp") === "1" ? 5_000_000 : 3_000_000) : 1_200_000, audioBitsPerSecond: goesOut ? 96_000 : 64_000 }),
      audio: new MediaRecorder(audioStream, { mimeType: pick(["audio/webm;codecs=opus", "audio/webm"]), audioBitsPerSecond: 32_000 }),
    });
    let recorders: ReturnType<typeof make> | null = null;
    const seq = { stage: 0, audio: 0 };
    let sending: Promise<void> = Promise.resolve(); // chunks go one at a time, in order
    const start = async () => {
      if (goesOut) tab = await captureTab();
      if (tab) await rightSize(tab);
      if (over) return;
      const sound = tab?.getAudioTracks() ?? [];
      if (sound.length) ctx.createMediaStreamSource(new MediaStream(sound)).connect(mixOut); // clips play in the page; everyone's microphones don't
      const r = make(tab ?? canvas.captureStream(fps));
      recorders = r;
      for (const kind of ["stage", "audio"] as const) {
        r[kind].ondataavailable = (e) => {
          if (!e.data.size) return;
          const n = ++seq[kind];
          sending = sending.then(async () => { await window.recorderChunk?.(kind, n, await toBase64(e.data)); }).catch((err) => event("chunk-failed", String(err)));
        };
        r[kind].start(chunkMs);
      }
      t0 = Date.now();
      event("recording", tab ? "the whole picture" : goesOut ? "cameras only" : "");
    };
    let t0 = Date.now();

    // The relay: one receive-only connection; tracks are pulled as the stage changes (like a listener's, lib/rooms.ts pullsFor).
    const pc = new RTCPeerConnection({ bundlePolicy: "max-bundle" });
    // The relay addresses (STUN and our TURN relay) come first, before the first pull: without TURN, a data centre that can't reach
    // Cloudflare directly never connects, and nothing but the poster is recorded (v0.369.1). How the connection goes is logged.
    pc.onconnectionstatechange = () => event("relay-connection", pc.connectionState);
    const iceReady = call<{ iceServers?: RTCIceServer[] }>({ action: "ice" })
      .then((r) => { if (r.iceServers?.length) pc.setConfiguration({ bundlePolicy: "max-bundle", iceServers: r.iceServers }); })
      .catch((e) => event("ice-failed", String(e)));
    let fresh = true;
    const midToUid = new Map<string, string>();
    const pulled = new Map<string, { uid: string; mid: string; video: boolean; two?: boolean; size?: ViewSize }>(); // "a:uid@when" (sound) or "v:uid@when" (camera)
    pc.ontrack = (e) => {
      const uid = e.transceiver?.mid ? midToUid.get(e.transceiver.mid) : undefined;
      if (!uid) return;
      if (e.track.kind === "video") {
        const v = document.createElement("video"); v.muted = true; v.playsInline = true;
        v.srcObject = new MediaStream([e.track]); void v.play().catch(() => {});
        cams.set(uid, v); showVideos();
        // Video only once a picture has really arrived (a track can be announced and never carry a frame).
        v.addEventListener("resize", () => { if (!hadVideo && v.videoWidth > 0) { hadVideo = true; event("video-frames", `${v.videoWidth}x${v.videoHeight}`); } });
        e.track.onended = () => { if (cams.get(uid) === v) { cams.delete(uid); showVideos(); } };
        return;
      }
      sources.get(uid)?.disconnect();
      const src = ctx.createMediaStreamSource(new MediaStream([e.track])); src.connect(mics); sources.set(uid, src);
    };
    const relay = async (body: Record<string, unknown>) => { const r = await call<RelayRes>({ action: "relay", ...body, ...(fresh ? { fresh: true } : {}) }); fresh = false; return r; };
    let queue: Promise<unknown> = iceReady;
    // A camera that comes in several sizes (lib/picture-size.ts): 720p while it fills most of the picture.
    const sizesNow = (s: State): Record<string, ViewSize> => (s.sharp ? sizesFor(s.studio ?? null, s.stage.map((x) => x.uid), s.hostUid, 1280, "big") : {});
    const resize = async (s: State) => {
      const sizes = sizesNow(s), of = (u: string) => sizes[u] ?? "small";
      const change = [...pulled.values()].filter((v) => v.two && ((v.size ?? "small") !== of(v.uid) || (v.size === "big" && short(cams.get(v.uid)) && Date.now() - asked > 30_000)));
      if (!change.length) return;
      asked = Date.now();
      await relay({ op: "size", tracks: change.map((v) => ({ mid: v.mid, size: of(v.uid) })) });
      for (const v of change) v.size = of(v.uid);
    };
    let asked = 0;
    const short = (v?: HTMLVideoElement) => !!v?.videoWidth && Math.min(v.videoWidth, v.videoHeight) < 600; // the small one still comes: asked for again
    const pullSome = async (add: Pull[], video: boolean, sizes: Record<string, ViewSize> = {}) => {
      if (!add.length) return;
      const res = await relay({ op: "pull", uids: add.map((a) => a.uid), ...(video ? { video: true, sizes } : {}) }).catch(() => null);
      if (!res?.tracks?.length) return;
      for (const t of res.tracks) { const w = add.find((a) => a.uid === t.uid); if (w) { pulled.set(w.key, { uid: t.uid, mid: t.mid, video, two: t.two, size: sizes[t.uid] }); midToUid.set(t.mid, t.uid); } }
      if (res.offer) {
        await pc.setRemoteDescription(res.offer);
        const a = await pc.createAnswer(); await pc.setLocalDescription(a);
        if (res.renegotiate) await relay({ op: "answer", answer: { type: a.type, sdp: a.sdp ?? "" } });
      }
    };
    const sync = (s: State) => { queue = queue.then(async () => {
      const want = [...s.pulls.map((p) => ({ ...p, key: `a:${p.key}` })), ...(s.videoPulls ?? []).map((p) => ({ ...p, key: `v:${p.key}` }))];
      const keys = new Set(want.map((p) => p.key));
      const gone = [...pulled].filter(([k]) => !keys.has(k));
      for (const [k, v] of gone) {
        pulled.delete(k); midToUid.delete(v.mid);
        if (v.video) { cams.delete(v.uid); showVideos(); } // camera off: back to the poster
        else { sources.get(v.uid)?.disconnect(); sources.delete(v.uid); }
      }
      if (gone.length) await relay({ op: "close", mids: gone.map(([, v]) => v.mid) }).catch(() => {});
      const add = want.filter((p) => !pulled.has(p.key));
      await pullSome(add.filter((p) => p.key.startsWith("a:")), false);
      await pullSome(add.filter((p) => p.key.startsWith("v:")), true, sizesNow(s));
      await resize(s);
    }).catch((e) => event("relay-failed", String(e))); };

    let started = false;
    const stop = async () => {
      if (over) return;
      over = true;
      clearInterval(poll); clearInterval(drawTimer);
      const ended = Promise.all((["stage", "audio"] as const).map((k) => new Promise<void>((res) => { const r = recorders?.[k]; if (!r || r.state === "inactive") return res(); r.onstop = () => res(); r.stop(); })));
      await ended; await sending;
      tab?.getTracks().forEach((t) => t.stop());
      pc.close(); void ctx.close().catch(() => {});
      await window.recorderDone?.({ hadVideo, seconds: Math.round((Date.now() - t0) / 1000) });
      setLine("Done.");
    };
    window.recorderStop = () => { void stop(); };
    const tick = async () => {
      try {
        const s = await call<State>({ action: "state" });
        state = s;
        if (goesOut) { setView(s); mics.gain.value = tab && s.pro && reelAt(s.studio?.reel) ? 0 : 1; }
        if (s.poster && s.poster !== posterSrc) { posterSrc = s.poster; poster.src = s.poster; }
        if (!s.live) { void stop(); return; }
        if (!started) { started = true; void start().catch((e) => event("start-failed", String(e))); }
        sync(s);
      } catch (e) { event("state-failed", String(e)); }
    };
    void ctx.resume();
    const poll = setInterval(tick, 2000);
    void tick();
    return () => { void stop(); };
  }, [roomId, token]);
  // One <canvas> in both looks, so the effect above keeps drawing on the one that shows.
  const people = view?.stage ?? [];
  const who = (u: string) => people.find((p) => p.uid === u);
  return (
    <main data-goes-out={out || undefined} style={out ? { position: "fixed", inset: 0, width: 1280, height: 720, overflow: "hidden", background: "#1A1210", zIndex: 1 } : { background: "#1A1210", color: "#F6EFE6", minHeight: "100vh", padding: 16, fontFamily: "sans-serif" }}>
      <canvas ref={canvasRef} style={out ? { position: "absolute", inset: 0, width: 1280, height: 720 } : { width: 640, height: 360 }} />
      {!out && <p id="recorder-line">{line}</p>}
      {out && view?.studio && (
        <div style={{ position: "absolute", inset: 0 }}>
          <ProgramFrame studio={view.studio} stage={people.map((p) => p.uid)} hostUid={view.hostUid} me="" myCam={null} videos={videos} crops={view.crops}
            person={(u) => ({ name: who(u)?.name ?? "Guest", avatar: who(u)?.avatar ?? "" })} sub={(u) => who(u)?.sub ?? ""} badge={(u) => !!who(u)?.badge} pro={!!view.pro} reelSound />
        </div>
      )}
      {/* A tab that doesn't change sends no pictures: one point that always moves keeps them coming. */}
      {out && <i aria-hidden className="animate-pulse" style={{ position: "absolute", right: 0, bottom: 0, width: 2, height: 2, background: "#5c0820", zIndex: 2 }} />}
    </main>
  );
}

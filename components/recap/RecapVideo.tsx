"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SONGS } from "@/lib/songs";
import { RECAP_VIDEO_PICTURES, RECAP_VIDEO_SECONDS, type Recap } from "@/lib/recap";
import { drawFrame, loadImage, sameSite } from "./draw";

// "Make my recap video" (owner, 24 Dec 2026: "have them create a simple image or video from the images with NotesApp sounds of their
// Choice"): made in the browser from the creator's own pictures and one of #NotesApp's own sounds (public/songs, so the recording keeps
// the sound), 15 or 30 seconds, portrait. Nothing is uploaded: they download it or share it straight to an app.
type Props = { recap: Recap; pictures: string[]; handle: string; onClose: () => void };

const SOUNDS = SONGS.filter((s) => s.house);
function pickType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) if (MediaRecorder.isTypeSupported(t)) return t;
  return "";
}

export default function RecapVideo({ recap, pictures, handle, onClose }: Props) {
  const [chosen, setChosen] = useState<string[]>(() => pictures.slice(0, 8));
  const [sound, setSound] = useState(SOUNDS[0]?.id ?? "");
  const [seconds, setSeconds] = useState<number>(RECAP_VIDEO_SECONDS[0]);
  const [state, setState] = useState<"idle" | "making" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const [video, setVideo] = useState<{ url: string; blob: Blob; ext: string } | null>(null);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLAudioElement | null>(null);
  const type = useMemo(pickType, []);
  useEffect(() => () => { preview.current?.pause(); if (video) URL.revokeObjectURL(video.url); }, [video]);

  const toggle = (p: string) => setChosen((c) => (c.includes(p) ? c.filter((x) => x !== p) : c.length >= RECAP_VIDEO_PICTURES ? c : [...c, p]));
  const listen = (id: string) => {
    setSound(id);
    preview.current?.pause();
    const s = SOUNDS.find((x) => x.id === id);
    if (!s) return;
    const a = new Audio(s.src);
    a.currentTime = s.hook;
    void a.play().catch(() => {});
    preview.current = a;
    setTimeout(() => { if (preview.current === a) a.pause(); }, 6000);
  };

  async function make() {
    preview.current?.pause();
    const el = canvas.current;
    const song = SOUNDS.find((s) => s.id === sound);
    if (!el || !type) { setError("This browser can't make videos. Try Chrome, or Safari on a recent iPhone."); return; }
    setError(""); setState("making"); setProgress(0);
    try {
      const imgs = (await Promise.all(chosen.map(loadImage))).filter((x): x is HTMLImageElement => !!x);
      const ctx = el.getContext("2d")!;
      const ac = new AudioContext();
      const dest = ac.createMediaStreamDestination();
      const gain = ac.createGain();
      gain.connect(dest);
      let audio: HTMLAudioElement | null = null;
      if (song) {
        audio = new Audio(song.src);
        audio.crossOrigin = "anonymous";
        audio.currentTime = song.hook;
        ac.createMediaElementSource(audio).connect(gain);
      }
      const stream = new MediaStream([...el.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 });
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
      drawFrame(ctx, recap, handle, imgs, 0, seconds);
      rec.start(250);
      if (audio) await audio.play().catch(() => {});
      const start = performance.now();
      await new Promise<void>((res) => {
        const tick = () => {
          const t = (performance.now() - start) / 1000;
          if (t >= seconds) return res();
          if (t > seconds - 1.2) gain.gain.value = Math.max(0, (seconds - t) / 1.2); // fade the sound out at the end
          drawFrame(ctx, recap, handle, imgs, t, seconds);
          setProgress(Math.round((t / seconds) * 100));
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      rec.stop();
      audio?.pause();
      await stopped;
      void ac.close();
      const blob = new Blob(parts, { type: type.split(";")[0] });
      setVideo({ url: URL.createObjectURL(blob), blob, ext: type.includes("mp4") ? "mp4" : "webm" });
      setState("done");
    } catch {
      setError("Couldn't make the video. Please try again.");
      setState("idle");
    }
  }

  const fileName = `notesapp-recap-${recap.period}.${video?.ext ?? "mp4"}`;
  async function share() {
    if (!video) return;
    const file = new File([video.blob], fileName, { type: video.blob.type });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: `My ${recap.label} on #NotesApp` }).catch(() => {});
    else download();
  }
  function download() {
    if (!video) return;
    const a = document.createElement("a");
    a.href = video.url; a.download = fileName; a.click();
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Make my recap video">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-card p-5 sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson">Recap video · {recap.label}</p>
            <h2 className="mt-1 font-display text-3xl">Make it yours</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full bg-paper text-xl">×</button>
        </div>

        {state === "done" && video ? (
          <div className="mt-4">
            <video src={video.url} controls playsInline className="mx-auto max-h-[60vh] rounded-2xl bg-ink" />
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={share} className="rounded-full bg-crimson py-3 font-ui text-sm font-semibold text-paper">Share</button>
              <button type="button" onClick={download} className="rounded-full border border-rule py-3 font-ui text-sm font-semibold">Download</button>
            </div>
            <p className="mt-2 text-xs text-slate">Share it to WhatsApp, Instagram, TikTok or ClickIt-Na from your phone, or download it.</p>
            <button type="button" onClick={() => { setState("idle"); setVideo(null); }} className="mt-3 text-sm text-crimson underline">Make another</button>
          </div>
        ) : (
          <>
            <p className="mt-4 font-ui text-sm font-semibold">Pictures <span className="font-normal text-slate">{chosen.length} of {Math.min(RECAP_VIDEO_PICTURES, pictures.length)}</span></p>
            {pictures.length ? (
              <div className="mt-2 grid grid-cols-4 gap-2">
                {pictures.map((p) => (
                  <button key={p} type="button" onClick={() => toggle(p)} aria-pressed={chosen.includes(p)} className={`relative aspect-square overflow-hidden rounded-xl border-2 ${chosen.includes(p) ? "border-crimson" : "border-transparent opacity-50"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sameSite(p)} alt="" className="h-full w-full object-cover" />
                    {chosen.includes(p) && <span className="absolute right-1 top-1 rounded-full bg-crimson px-1.5 text-[11px] font-bold text-paper">{chosen.indexOf(p) + 1}</span>}
                  </button>
                ))}
              </div>
            ) : <p className="mt-1 text-sm text-slate">No pictures yet: the video uses #NotesApp colours instead.</p>}
            <p className="mt-1 text-xs text-slate">Your top posts are picked first; tap to swap any.</p>

            <p className="mt-5 font-ui text-sm font-semibold">Sound</p>
            <div className="mt-2 space-y-1.5">
              {SOUNDS.map((s) => (
                <button key={s.id} type="button" onClick={() => listen(s.id)} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left ${sound === s.id ? "border-crimson bg-crimson/5" : "border-rule"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.cover} alt="" className="h-9 w-9 rounded-lg object-cover" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-ui text-sm font-semibold">{s.title}</span><span className="text-xs text-slate">#NotesApp sound · {s.artist}</span></span>
                  {sound === s.id && <span className="text-crimson">✓</span>}
                </button>
              ))}
            </div>

            <p className="mt-5 font-ui text-sm font-semibold">Length</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {RECAP_VIDEO_SECONDS.map((s) => (
                <button key={s} type="button" onClick={() => setSeconds(s)} className={`rounded-full border py-2 font-ui text-sm font-semibold ${seconds === s ? "border-crimson bg-crimson text-paper" : "border-rule"}`}>{s} s{s === 15 ? " · stories" : ""}</button>
              ))}
            </div>
            {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button type="button" onClick={make} disabled={state === "making"} className="mt-5 w-full rounded-full bg-crimson py-3.5 font-ui text-base font-semibold text-paper disabled:opacity-70">
              {state === "making" ? `Making your video… ${progress}%` : "Make video"}
            </button>
            {state === "making" && <p className="mt-2 text-center text-xs text-slate">Keep this page open: it plays through once while it records.</p>}
          </>
        )}
        <canvas ref={canvas} width={720} height={1280} className="hidden" />
      </div>
    </div>
  );
}
